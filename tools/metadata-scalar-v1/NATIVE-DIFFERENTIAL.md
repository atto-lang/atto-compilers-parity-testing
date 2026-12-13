## Native metadata differential (Linux)

Run from the parity repository root:

```
cargo +1.88.0 run --locked --bin metadata_native_differential -- llvm /path/to/compiler /path/to/corpus.tsv SHA256
```

Use `forge` for the Forge x86_64 artifact path and optionally `--clang PATH`. The Rust runner replaces `native-differential.py`; it retains the digest-bound 90-case corpus, canonical base64 and UTF-8 validation, actual compile/link/run at -O0/-O2, explicit rejection and genuine SIGILL/SIGTRAP checks, and the Forge max-arity UNSUPPORTED distinction. No host or mock result counts as backend parity. Requires GNU timeout, sh and clang; disables core dumps. Unit tests cover parser and process-status controls, not real compiler execution. The caller must independently bind the compiler identity and corpus SHA-256. No private-source export.

Use `forge-full` only when explicitly qualifying a candidate with 16 ordinary argument support. It requires the positive `max-arity` case to compile, link and execute at both optimization levels (154 executions, zero unsupported); failure or explicit rejection fails the run. The legacy `forge` profile still requires an explicit rejection (152 executions, one unsupported). No automatic downgrade. Corpus loading is bounded before validation.

Use `cranelift` for the explicit closed metadata object emitter. Link the emitted object with the existing four-i64-plus-out-pointer status ABI. A checked overflow requires status 1 and an untouched output sentinel; unexpected statuses and modified outputs on failure are rejected. This is not a signal trap. Require the 90 cases, 154 linked guest executions (20 checked failures), 13 admission rejections and zero unsupported; no host fallback. The unit test compiles a small C ABI oracle, not an Atto compiler guest.
