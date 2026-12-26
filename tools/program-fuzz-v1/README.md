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

[`.github/workflows/program-fuzz.yml`](../../.github/workflows/program-fuzz.yml) builds `attoc` from a pinned `atto-source.rs` commit. It checks that the golden fixture is current, runs the JS and Rust tests (including the `rs` adapter smoke tests), then runs 300 fixed-seed programs on `rs`, avoiding the Boolean spellings the pinned compiler rejects, and `--fail-on-findings`. Receipts are uploaded as the `program-fuzz-receipts` artifact. It can be run manually with another seed and count. LLVM is `not_executed` in CI because it needs a CMake/LLVM build. Bump `ATTO_SOURCE_RS_SHA` deliberately: a new compiler can surface new findings.

### Keeping the two implementations identical

The generator's sequence of random draws is part of the format. `tests/fixtures/program-fuzz-v1-golden.json` (from `node tools/program-fuzz-v1/golden.mjs`) pins 300 seeded cases and 20 arbitrary replays: each one's choice record, spans, printed source and oracle result. The Rust test `matches_the_js_reference_golden_fixture` must match it byte for byte. Any change to the generator bumps `GENERATOR_VERSION` and regenerates the fixture. `--replay` refuses a receipt from another generator version, because its choices would decode to a different program. The JS test suite still runs with `node --test tests/program-fuzz-v1.test.mjs`.

## Design

- **One specified PRNG.** [SplitMix64](prng.mjs), checked against its published test vector. `caseSeed(runSeed, i)` makes every case reproducible on its own on any host.
- **Choice-sequence generation, the Hypothesis design.** Every random decision is a `draw(n)` that gets recorded. Any sequence, including a truncated or edited one, regenerates a well-typed program, and choice 0 is always the simplest option.
- **Generic shrinking.** [`shrink.mjs`](shrink.mjs) shrinks the choice sequence, not the AST. The generator marks a span for each statement, expression and list element, and the shrinker deletes and hoists whole spans, then deletes, zeroes and lowers raw choices. A candidate replaces the current best only when it is smaller in shortlex order and still triggers the same failure, so shrinking always terminates. Shrinking keeps the same failure signature, including the normalized diagnostic, so it can't drift to a different bug.
- **Exact oracle.** [`lang.mjs`](lang.mjs) evaluates with BigInt: checked i64 `+ - *` and unary `-` trap on overflow (spec ch. 17), `?:` evaluates only the chosen arm, and/or stop at the deciding operand, and exclusive or evaluates both. About 25–30% of generated programs trap, so overflow detection is tested as heavily as values are.
- **Termination by construction.** Helpers call only earlier helpers. The only recursion is a self call that decreases a `fuel` parameter, with a literal of 0–6 at every outside call site.
- **Receipts.** Each finding directory holds `shrunk.atto`, `original.atto` and `receipt.json`. The receipt records the seeds, the shrunk choice sequence, the oracle, every observation, and the path and SHA-256 of each compiler binary.

### Generated subset

Apart from the Boolean operators, this is the intersection that both local backends accepted when probed on 2026-12-18: `fnc` helpers with `int` and `bool` parameters and results, self-recursion on fuel, `val` and `let` locals (with and without `: T`), assignment to `let`, `if … then … [else …] fi` and the guard `if c then return e; fi`, `?:`, `< <= > >= == !=` on ints, `== !=` and `!` on bools, and/or/xor in all nine spellings (`&& || ^^`, `and or xor`, two-argument `And Or Xor`), `+ - *`, unary `-`, and literals biased toward i64 boundaries.

It deliberately excludes loops (the LLVM compiler rejects source loops without continuation lowering), `let mut` (rejected by the LLVM compiler), `elif`, braces, `/` and `%` (result type undecided or removed), `And`/`Or`/`Xor` with three or more arguments or an array, and a bare `-9223372036854775808` literal (MIN is generated as `-9223372036854775807 - 1`). `--parens arith` relies only on `+ - *` precedence, which `programs/02-operator-precedence` already pins. Every other compound operand gets parentheses, so the oracle never depends on an unsettled precedence.

## Findings so far

### Boolean operators (2026-12-26, generator v2)

The language owner decided on 2026-12-19 that `&&` `||` `^^`, `and` `or` `xor`, and `And()` `Or()` `Xor()` are all Boolean operators. That overrides [`CANONICAL_BOOLEAN_OPERATORS_V1.md`](https://github.com/atto-lang/atto-spec/blob/main/docs/CANONICAL_BOOLEAN_OPERATORS_V1.md) on spelling only; [atto-spec#1086](https://github.com/atto-lang/atto-spec/pull/1086) is the draft that updates it. The oracle takes evaluation order from that document: and/or stop at the deciding operand, `Xor` evaluates both. The owner confirmed on 2026-12-26 that the word forms evaluate exactly like the punctuation.

| Spelling | Shape | `rs` `b66761aa5` (`main`, 2026-12-11, the CI pin) | `rs` `2245d1f38` (unpushed repair branch, 2026-12-26) | `llvm` `932a00030` (`main`, 2026-12-26) |
| --- | --- | --- | --- | --- |
| `&&` `\|\|` | `logic-punct` | agrees | agrees | agrees |
| `And` `Or` | `logic-call` | agrees | agrees | agrees |
| `Xor` | `logic-call-xor` | agrees | agrees | agrees |
| `and` `or` | `logic-word` | rejected | agrees | rejected |
| `xor` | `logic-word-xor` | rejected | rejected | rejected |
| `^^` on bools | `logic-punct-xor` | rejected | rejected | rejected |

With the rejected spellings avoided there was no disagreement: 300 programs on the pinned `rs`, 500 on the repair branch and 240 on LLVM. `atto-source.rs` `main` itself (`ab476295e`) did not compile on 2026-12-26, so it was not tested.

As a positive control, a stale local `attoc` built on 2026-11-07 evaluates `And`/`Or` eagerly, and the fuzzer reports it as `value->trap`, shrunk to:

```atto
pub fnc main(): int {
  val v0 = false;
  val v1 = (!And(v0, (9223372036854775807 + 2) < 0)) ? 0 : 0;
  return v1;
}
```

The first version of this generator missed that bug in 200 programs, because only about 0.17% of programs had a skipped operand that would trap. The generator now makes one in four right operands of and/or a guaranteed overflow, which raises that to about 2.5%. A JS test checks that the CI run's own 300 programs can expose the bug.

### Fixed since the first run (2026-12-18)

The first 1,140 programs reported two `rs` rejections: a ternary inside an `if` condition (`cond-ternary`), and an `else` branch whose first statement is an `if` (`else-leading-if`). Those runs used a stale local `attoc` built on 2026-11-07. Both programs compile and run correctly on the two newer `rs` builds above, so neither is an open finding and CI no longer avoids them. The shapes stay available for older compilers. LLVM agreed on all 1,140, using a locally modified build.

## Next steps

- Configure `ORES_PARITY_<BACKEND>_COMPILE`/`_RUN` for Java, .NET, Cranelift and Forge so each runs as a `.tpl` backend, and write full-value adapters for the most important ones.
- The `rs` backend starts Node once per program, which makes a Rust run about 2.5x slower than the JS prototype, which ran wasm in-process. A long-lived guest runner would remove that cost.
- Grow the subset as backends admit features: classes and objects (ownership moves), actors (mail sequences, which make this a model-based test), and loops once LLVM lowers them.
- Promote a triaged finding into `programs/` as a self-checking fixture (`return result == expected ? 42 : 1;`) through the normal validation process.
- Add a scheduled random-seed run and an LLVM lane to the CI workflow.
