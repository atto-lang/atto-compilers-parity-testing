# CLI naming migration inventory — 2026-12-04 (candidate)

AttoLang (formerly Oreslang / ores-lang) uses the `atto` developer CLI and
`attoc` compiler CLI where implemented. The following are observed
manifest declarations, not installed binary discovery or execution evidence.
A current project name does not imply current artifact coordinates.

| Backend | Exact public source revision and manifest | Observed declaration | Migration obligation |
| --- | --- | --- | --- |
| Rust | [Cargo.toml](https://github.com/atto-lang/atto-source.rs/blob/8a6aa4a9821c222ea245f22c15b6e82cea42fd08/Cargo.toml) | Explicit `attoc` binary | Build, invoke and certify the declared compiler CLI |
| LLVM | [Cargo.toml](https://github.com/atto-lang/atto-source.llvm/blob/dcb15ba7e17c544cf781d1fb03e925840deac8c3/Cargo.toml) | `atto-llvm` binary | Determine supported profiles; test canonical adapter without removing existing entry point |
| Java | [pom.xml](https://github.com/atto-lang/atto-source.java/blob/bfaf9bdbf4c88cb285055c5bb7eab47f982f444c/pom.xml) | Historical `dev.oreslang:oreslang-source`, `dev.oreslang.launcher.OresMain` | Preserve artifact/class consumers; test canonical launcher separately |
| Cranelift | [Cargo.toml](https://github.com/atto-lang/atto-source.cranelift/blob/7ff88a673aef8eaa7c58b8f6c6986a0705c30260/Cargo.toml) | Historical `orescranelift` package and default-run | Preserve default-run and ABI; test new entry point and compatibility |
| JavaScript | [package.json](https://github.com/atto-lang/atto-source.js/blob/fb021cf9f69527ff9c84078f261eb0f72cebc2f0/package.json) | Current `@atto-lang/source-js`, historical `oreslang-jsc` bin | Preserve existing CLI consumers while testing new CLI exposure |
| Wasm host | [package.json](https://github.com/atto-lang/atto-source.wasm/blob/283bb939e2270fac02a3a8ec6c5fc50c44d99bbc/package.json) | Historical `@oreslang/source-wasm`, no declared bin | Test package import migration; do not invent a separate compiler |

Blob OIDs in row order:
`8270622a634ede8b26521004674a36bc1c210bc0`,
`e52fba88e3cd24f0cbc14e5876dc376d1cca108c`,
`f870bfe746a0d6f3f567d21839952ec301dec906`,
`72a36492a8b98f93d4167b6f82b4c9f95e87376d`,
`16897b4dee5fb02c8d85a0046970852f97255fa8`,
`2b7f1138e6ab886bd7ae4adef3df4dacc534cae6`.

Forge, .NET and Wasmtime still require discovery of actual build manifests and
entry points. No claim is made about every package or backend.

## Candidate refinement contract

For a specific supported CLI profile, let C(a,e,f) and L(a,e,f) be the
observations of the canonical and legacy entry points, with fixed argument
vector a, supported environment e, and identical input fixture f.
An observation comprises exit status, stdout/stderr bytes (with explicitly
specified normalization only), output artifact identities or declared semantic
equivalence, and permitted filesystem effects.

A compatibility alias is certified only if its declared supported domain D
satisfies:

For every (a,e,f) in D, C(a,e,f) = L(a,e,f).

Outside D, unsupported cases must be explicitly reported, not silently treated
as equivalent. This relation is reflexive, symmetric and transitive for
observations with a fixed normalization and common domain, by equality.
It does not prove a real alias satisfies the relation. Different domains,
different normalization rules, or uncontrolled nondeterministic effects
invalidate an equivalence claim.

Minimum executable tests: help/version, valid source, malformed source,
unknown options, missing operands, empty arguments, spaces, Unicode, literal
argument boundaries, exit status propagation, and output artifact or guest
equivalence where applicable. Keep actual argv elements intact; no shell
re-tokenization. Package imports, Java classes and ABI symbols require
separate compatibility tests, not CLI equivalence alone.

All executable cells are NOT_EXECUTED in this inventory. Exact manifest
readback is source evidence only. Do not mark a backend passed on this basis.
Do not duplicate the existing guest parity runner; use reviewed adapters and
the existing exact-head evidence contract.


## Finite argument-preservation model

The alias must preserve the logical argument vector (excluding argv[0]).
For an identity mapping I, length(I(a)) = length(a), and every component
I(a)[i] = a[i] by definition. No splitting, trimming, reordering, dropping
empty values or Unicode normalization is permitted by this contract.
Equality of the argument vectors is necessary, not sufficient, for
observational CLI equivalence.

The standalone Rust model at
`tests/cli_alias_argument_model_v1.rs` enumerates vectors of length 0–4
over nine representative tokens (including empty, whitespace, decomposed
and composed Unicode, and option-looking arguments): 7,381 vectors.
The independent interactive model executed 22,143 assertions and detected
7/7 defective transforms. An initial corpus lacked boundary whitespace
and missed the trimming mutant; the revised corpus detects it. The Rust
file and real compiler CLI tests need independent execution evidence.

```sh
rustc --edition=2021 -D warnings --test tests/cli_alias_argument_model_v1.rs -o /tmp/cli-alias-model
/tmp/cli-alias-model --nocapture
```


## Finite observation-equivalence model

An observation is a five-component tuple (exit status, stdout, stderr,
artifact identity, permitted effects). With missing evidence represented
by None, certification is defined only when both observations exist and
all five components agree. In particular, two missing observations do
not constitute equivalence evidence.

The independent finite model enumerates 64 distinct observations plus one
missing-evidence state: 4,225 pairs, 16,900 assertions, and 7/7 defective
gates detected (five omitted components and two permissive missing-evidence
rules). A standalone Rust reproduction is provided in
`tests/cli_alias_observation_model_v1.rs`. This is a bounded equality
model, not a proof of the compiler implementations or arbitrary effects.
