# Distributed actor conformance matrix

Status: proposed; not implemented or qualified.

## Scope

Define backend-neutral JSON fixtures for identity, epochs, checkpoint format, journal replay, mailbox bounds, cancellation and recovery. Compare observable traces with normalized nondeterminism. Cover Java, Rust, LLVM, Forge, .NET, Cranelift, Wasm, JS and Wasmtime where supported; unsupported is explicit, never pass. Keep AOT and JIT evidence separate.

## Acceptance criteria

Require exact-head executed positive and negative tests; zero-step/no-runner is NOT_EXECUTED. Include stale epoch, duplicate message, partition and corrupted checkpoint controls.

## Integration

Coordinate with atto-spec, atto-common-source, atto-durable-objects.atto, atto-db, atto-deploy-stack.rs, atto-formal-verification and atto-compilers-parity-testing. Preserve bounded memory, cancellation cleanup and zero-GC-capable AOT where applicable. No production guarantee until implementation and exact-head qualification.
