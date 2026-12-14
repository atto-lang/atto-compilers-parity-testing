# Shared replayable byte-stream conformance reference v1

This candidate consolidates the exact public fixture, ordered 80-receipt transcript and six SMT models already exercised in WASM #467. Java #2464, LLVM #1315, .NET #514, WASM and Cranelift use the same ordered receipt labels. This is not evidence that all those guests ran.

Run `cargo +1.88.0 run --locked --bin replay_stream_reference` with Z3 installed. The independent pins in the verifier and manifest bind the fixture and model blobs; it requires exact complete solver output and the fixture's receipt order. Expected: 36 UNSAT obligations and 20 SAT controls. Append-transaction and bounded-commit models assume private staging and a non-failing, non-suspending owner-exclusive publication region; they do not prove an implemented allocator, runtime, concurrent cancellation or compiler lowering.

All applicable backends should consume the same reviewed fixture and output oracle. Backend-specific relative import adjustments must be explicit; require independent exact-head compiler/artifact and actual execution evidence before reporting native parity. No host/reference output counts as guest execution. Logical payload capacity is not RSS. HDL applicability requires a separate target-profile decision. This contract grants no runtime capabilities and modifies no release certification gate.

The Rust verifier additionally tests malformed inventories, duplicate labels and incomplete or reordered solver transcripts. It checks all raw Git blob identities before invoking any solver. The native metadata adapter inherited from main is a separate Rust-only policy blocker; no exception to that policy is added here.
