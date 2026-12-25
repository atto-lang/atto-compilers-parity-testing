# program-fuzz-v1: generated differential programs

A prototype that turns the parity harness's hand-written corpus into property-based testing. It generates well-typed AttoLang programs, computes the expected result with an exact reference evaluator, runs every available backend, and shrinks any disagreement to a small program with a replayable receipt.

**Evidence class: exploratory.** A clean run is not a parity pass for any fixture. A finding is a lead to triage against [atto-spec](https://github.com/atto-lang/atto-spec), not a verified compiler bug. Nothing here changes `manifest.json` or any status file.

## Run it

The implementation is the Rust binary `program-fuzz` in the parity runner (`tools/parity-runner/src/bin/program-fuzz/`). This directory holds the JS reference it was ported from, and that reference produces the golden fixture the port is tested against.

```sh
cargo run --release --locked --manifest-path tools/parity-runner/Cargo.toml --bin program-fuzz -- --seed 42 --count 300
cargo run ... --bin program-fuzz -- --list-backends
cargo run ... --bin program-fuzz -- --show 42:7                 # one program + oracle, no backends
cargo run ... --bin program-fuzz -- --replay fuzz-findings/<id>/receipt.json
cargo test --locked --manifest-path tools/parity-runner/Cargo.toml --bin program-fuzz
```

Options: `--backends rs,llvm,java.tpl`, `--shrink-budget N` (backend runs per finding, default 600), `--out DIR` (default `fuzz-findings/`), `--parens arith|full`, `--avoid SHAPE,...`, `--quiet`.

| Backend | Compiler | How it runs |
| --- | --- | --- |
| `rs` | `ATTOC`, else `../atto-source.rs/target/{release,debug}/attoc` | wasm guest through `tools/guest/run-wasm-i64.mjs` (`NODE`); full i64 result, trap or nonzero `panic_code` |
| `llvm` | `ATTO_LLVMC`, else `../atto-source.llvm/build/oreslang-llvmc` | IR linked by `CLANG` with a C driver that prints the full i64; `llvm.trap` arrives as SIGTRAP/SIGILL |
| `<name>.tpl` | the parity runner's `ORES_PARITY_<NAME>_COMPILE` / `_RUN` templates ([docs/BACKEND_ADAPTERS.md](../../docs/BACKEND_ADAPTERS.md)) | **self-checking**: compiles a variant whose `main` returns 42 when the oracle's value comes back and 43 otherwise |

Full-value adapters report the whole 64-bit result of `main`, so a wrong high bit is still a mismatch. A template backend sees only an exit status, so its evidence is weaker: a wrong value is detected but not reported, and any exit status other than 42/43, or any signal, counts as a trap. A crash for some other reason therefore also looks like a trap. For example, this drives LLVM through a template:

```sh
export ORES_PARITY_LLVM_COMPILE="sh -c '/abs/oreslang-llvmc {source} > {artifact}.ll && clang -w {artifact}.ll -o {artifact}'"
export ORES_PARITY_LLVM_RUN='{artifact}'
```

### CI

[`.github/workflows/program-fuzz.yml`](../../.github/workflows/program-fuzz.yml) builds `attoc` from a pinned `atto-source.rs` commit. It checks that the golden fixture is current, runs the JS and Rust tests (including the `rs` adapter smoke tests), then runs 300 fixed-seed programs on `rs` with the known shapes avoided and `--fail-on-findings`. Receipts are uploaded as the `program-fuzz-receipts` artifact. It can be run manually with another seed and count. LLVM is `not_executed` in CI because it needs a CMake/LLVM build. Bump `ATTO_SOURCE_RS_SHA` deliberately: a new compiler can surface new findings.

### Keeping the two implementations identical

The generator's sequence of random draws is part of the format. `tests/fixtures/program-fuzz-v1-golden.json` (from `node tools/program-fuzz-v1/golden.mjs`) pins 250 seeded cases and 20 arbitrary replays: each one's choice record, spans, printed source and oracle result. The Rust test `matches_the_js_reference_golden_fixture` must match it byte for byte. Any change to the generator bumps `GENERATOR_VERSION` and regenerates the fixture. The JS test suite still runs with `node --test tests/program-fuzz-v1.test.mjs`.

## Design

- **One specified PRNG.** [SplitMix64](prng.mjs), checked against its published test vector. `caseSeed(runSeed, i)` makes every case reproducible on its own on any host.
- **Choice-sequence generation, the Hypothesis design.** Every random decision is a `draw(n)` that gets recorded. Any sequence, including a truncated or edited one, regenerates a well-typed program, and choice 0 is always the simplest option.
- **Generic shrinking.** [`shrink.mjs`](shrink.mjs) shrinks the choice sequence, not the AST. The generator marks a span for each statement, expression and list element, and the shrinker deletes and hoists whole spans, then deletes, zeroes and lowers raw choices. A candidate replaces the current best only when it is smaller in shortlex order and still triggers the same failure, so shrinking always terminates. Shrinking keeps the same failure signature, including the normalized diagnostic, so it can't drift to a different bug.
- **Exact oracle.** [`lang.mjs`](lang.mjs) evaluates with BigInt: checked i64 `+ - *` and unary `-` trap on overflow (spec ch. 17), and `?:` evaluates only the chosen arm. About 25–30% of generated programs trap, so overflow detection is tested as heavily as values are.
- **Termination by construction.** Helpers call only earlier helpers. The only recursion is a self call that decreases a `fuel` parameter, with a literal of 0–6 at every outside call site.
- **Receipts.** Each finding directory holds `shrunk.atto`, `original.atto` and `receipt.json`. The receipt records the seeds, the shrunk choice sequence, the oracle, every observation, and the path and SHA-256 of each compiler binary.

### Generated subset

This is the intersection that both local backends accepted when probed on 2026-12-18: `fnc` helpers with `int` and `bool` parameters and results, self-recursion on fuel, `val` and `let` locals (with and without `: T`), assignment to `let`, `if … then … [else …] fi` and the guard `if c then return e; fi`, `?:`, `< <= > >= == !=` on ints, `== !=` and `!` on bools, `+ - *`, unary `-`, and literals biased toward i64 boundaries.

It deliberately excludes loops (the LLVM compiler rejects source loops without continuation lowering), `let mut` (rejected by the LLVM compiler), `elif`, braces, `/` and `%` (result type undecided or removed), `And` and `Or` (eager or short-circuit is unsettled), and a bare `-9223372036854775808` literal (MIN is generated as `-9223372036854775807 - 1`). `--parens arith` relies only on `+ - *` precedence, which `programs/02-operator-precedence` already pins. Every other compound operand gets parentheses, so the oracle never depends on an unsettled precedence.

## Findings so far (2026-12-18, `rs` and `llvm`)

1,140 generated programs: 140 with no shapes avoided, then 1,000 with both known shapes avoided. The oracle expects a value for 73% and a trap for 27%. LLVM agreed with the oracle on all 1,140. `atto-source.rs` agreed on everything except two distinct rejections, both untriaged:

1. **A ternary anywhere inside an `if` condition is rejected** (`E_SYNTAX: expected ')', found '?'`), even when nested, as in `if (false ? 0 : 0) < 0 then`. Spec chapter 16 gives `? :` an ordinary precedence level with no condition-context exclusion, and LLVM accepts it. Avoid it with `--avoid cond-ternary`.
2. **An `else` branch whose first statement is an `if` is rejected** (`E_SYNTAX: expected an expression, found keyword 'fi'`). `atto-source.rs` reads `else if` as an else-if arm, so the nested `if`'s `fi` closes the outer `if` early. LLVM treats it as a nested `if`. Spec chapter 16 lists `elif` and `elseif` but no two-word `else if`, so this is a spelling question for the spec, not just a parser fix. Avoid it with `--avoid else-leading-if`.

```atto
pub fnc main(): int {
  let v0 = false;
  if false then
    v0 = false;
  else
    if false then
      v0 = false;
    fi
  fi
  return 0;
}
```

With both shapes avoided, 1,000 programs (800 with `--parens arith`, 200 with `--parens full`) showed no disagreement between the oracle, `rs` and `llvm`. That includes 258 programs whose expected outcome was an overflow trap.

## Next steps

- Configure `ORES_PARITY_<BACKEND>_COMPILE`/`_RUN` for Java, .NET, Cranelift and Forge so each runs as a `.tpl` backend, and write full-value adapters for the most important ones.
- The `rs` backend starts Node once per program, which makes a Rust run about 2.5x slower than the JS prototype, which ran wasm in-process. A long-lived guest runner would remove that cost.
- Grow the subset as backends admit features: classes and objects (ownership moves), actors (mail sequences, which make this a model-based test), and loops once LLVM lowers them.
- Promote a triaged finding into `programs/` as a self-checking fixture (`return result == expected ? 42 : 1;`) through the normal validation process.
- Add a scheduled random-seed run and an LLVM lane to the CI workflow.
