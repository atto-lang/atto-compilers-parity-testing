# Portable scalar exit observation domain (candidate)

For the restricted scalar guest profile, a Wasm i64 return and native process status can be compared only when both are observed and the return is in the range 0..=255. A signal, trap, missing result, or out-of-range value is not evidence of equality. In particular truncating a larger return modulo 256 or clamping it can create false matches.

This is a deliberately small observation contract, not an assertion that every native operating system represents all exits this way. It does not normalize actual compiler errors, prove ABI equivalence, or certify all guests. Native process status cannot establish full i64 result equality without a separately verified output or ABI observation channel.

The standalone model exhausts all signed 16-bit values against 256 ordinary exit codes plus missing/signal controls; also tests absent Wasm evidence. It detects truncation, clamping, acceptance of missing/signal evidence, and acceptance of absent Wasm evidence. Run with `rustc --edition=2021 -D warnings -O --test tests/native_exit_observation_model_v1.rs -o /tmp/exit-observer && /tmp/exit-observer --nocapture`.
