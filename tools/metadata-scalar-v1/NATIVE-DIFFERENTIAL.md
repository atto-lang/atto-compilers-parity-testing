## Native metadata differential (Linux)

Run from the parity repository root:

```
cargo +1.88.0 run --locked --bin metadata_native_differential -- llvm /path/to/compiler /path/to/corpus.tsv SHA256
```

Use `forge` for the Forge x86_64 artifact path and optionally `--clang PATH`. The Rust runner replaces `native-differential.py`; it retains the digest-bound 90-case corpus, canonical base64 and UTF-8 validation, actual compile/link/run at -O0/-O2, explicit rejection and genuine SIGILL/SIGTRAP checks, and the Forge max-arity UNSUPPORTED distinction. No host or mock result counts as backend parity. Requires GNU timeout, sh and clang; disables core dumps. Unit tests cover parser and process-status controls, not real compiler execution. The caller must independently bind the compiler identity and corpus SHA-256. No private-source export.
