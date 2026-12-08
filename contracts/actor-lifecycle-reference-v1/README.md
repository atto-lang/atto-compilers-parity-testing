# Actor lifecycle reference V1

**HOST_REFERENCE_ONLY.** This proposed bounded contract is independent synthetic code, not production Atto source or a normative language specification.

The oracle explores 88 reachable serialized states and all 4,224 state/action pairs (two one-shot pins, two-bit generations). Five configurations execute the same input vectors: native C/GCC, native C/Clang with UBSan, Java, Node JS and freestanding Clang-generated Wasm with no host imports. Mode zero must match exactly; five guard-removal variants have exact mismatch counts 40, 288, 24, 24, 8. Rejection is failure-atomic; generation rollover, stale settlements, premature reclaim, pin reuse, and late publication are prohibited in this slice. The model permits already admitted continuations to settle after logical retirement without publishing a result. This does not prohibit all admitted-turn cleanup.

Local execution: 21,120/21,120 expected normal comparisons, all 25 mutation runs detected. Input SHA-256 6fad95ff983d04a9c0b4cc095a19bf445b272366ca058f81721d68ffb1119631; expected SHA-256 aa0808c744310b39f3b96ed5ff3dec1960d9ac125260ab557b82af66e47f69b1. Wasm SHA varies with actual toolchain; capture it in the run receipt.

Run `python3 -B model.py` with Python 3, GCC, Clang/LLD, UBSan runtime, JDK and Node 22. The harness uses temporary build directories, rejects stderr and bounds execution. CI requires exact source-local checkout and fixed input blobs.

Companion formal-verification #10 covers the u64 generation and cancellation interleavings. Existing actor-critical contract, source-level lifecycle guest, native incremental publication #76, link publication #92, and arithmetic provider #100 remain unchanged. Existing/legacy router and actor source fixtures require real compiler execution. No compiler backend is qualified here, including Wasmtime and Cranelift; no compiler changes, source export, memory model proof, real concurrency or reclamation allocation proof. Next map each action to actual production actor lifecycle APIs and execute the same positive/negative source guests with precise source/target provenance. Do not update parity scores from this reference receipt.
