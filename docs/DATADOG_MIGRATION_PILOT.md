# Draft: migration differential replay lane

Reuse existing provider and observer adapters (including open #62–64); add a workload-level migration lane rather than a new runner. Pin source bytes, dependency graph, target profile and per-backend compiler/runtime trees. Compare accepted programs by exit code, structured output and observable actor messages; compare negative programs by canonical diagnostic code and UTF-8 span. Never normalize away ordering required by specification, overflow or failure identity.

## Replay
Run original and candidate for fixed inputs; for concurrent programs use deterministic scheduler traces where supported or check allowed partial orders rather than exact arbitrary interleavings. Store minimized mismatches with seed, input, flags, both receipts and expected spec behavior. An existing compiler is a differential oracle, not infallible authority: resolve disagreements against spec and independent models.

## Gate
PASS only when required real guest runs and compile-reject cases pass. Unsupported, timeout, zero-step and missing toolchain are distinct non-passing states. Seed with scalar checked arithmetic and deterministic actor message sequences, then grow to full workloads. This is a proposed lane, not a claim of executed parity.
