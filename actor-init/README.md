# Integer actor startup across Atto compilers

The [proposal](https://github.com/atto-lang/atto-spec/pull/1181) gives a child one immutable startup snapshot. The caller selects every value explicitly. The child consumes its record once in on_start and keeps its own state. The [fixtures](https://github.com/atto-lang/atto-spec/pull/1182) and [Java implementation](https://github.com/atto-lang/atto-source.java/pull/3993) are the reference.

## Run locally

Use sibling checkouts named atto-source.TARGET, atto-runtime.wasm and atto-compilers-parity-testing. Use branch feature/actor-init-int-v1 for the experimental paths and feature/actor-init-v1 for Java. For short directory names such as js and rs, supply --root PATH pointing to their parent. Run from the parity checkout.

```sh
node actor-init/check.mjs
python3 actor-init/verify.py --targets js
python3 actor-init/verify.py --targets java
python3 actor-init/verify.py --report results.json
python3 actor-init/verify.py --targets js --source actor-init/snapshot.atto
printf '{"seed":"7"}\n' > bindings.json
printf '9\n0\n1\n' | python3 actor-init/verify.py --targets js --source actor-init/restart.atto --bindings bindings.json
```

The default suite runs eight experimental paths. Java runs separately through Maven and JDK 25. Use Python 3.10+, Node.js and the toolchains for your targets. C, Forge and LLVM require Clang with C11 and C++20. LLVM, Cranelift, Rust and RS use Cargo with their checked-in lockfiles and default target directories. NET requires the .NET 10 SDK. RS requires both Wasm host checkouts and Python wasmtime (tested with 51.0.0). Use trusted local programs only. The harness builds and executes native code.

## What the results mean

The suite checks for byte drift between each copy of the frontend, template/compile.mjs, checker and three fixture files. The checker applies all 13 invalid substitutions independently, checks supervisor input capture and exercises additional invalid cases. The runner expects exact output for the original snapshot (42|49), changed subtraction (49|42) and ordered evaluation (24042|49). A failed startup must produce the expected diagnostic with no successful output. Linked counter mail 4, 0, 2 must produce 44 then 42. UNSUPPORTED identifies recognized isolation gates. Other failures exit nonzero.

These are opt-in source lowerings for one typed schema, one state field and statically known integer operands. The caller may mutate locals between up to 16 spawns. A closed worker receives one unobserved String and replies once. The second supported shape is the linked counter. See snapshot.atto and restart.atto for complete syntax. The drivers specialize, serialize or fuse operations when their effects are fixed. Most do not implement a general supervisor. The replay case compares values across incarnations. It does not prove restart timing, accounting, concurrency, AOT or tenant isolation. Only NET executes the isolated variant among these eight. Java has separate lifecycle tests.

## Backend drafts

- [c](https://github.com/atto-lang/atto-source.c/pull/9) — Generated C11 uses a separate struct per child, checked atto_rt operations and a serial schedule. Zero retires the counter and triggers reconstruction.
- [llvm](https://github.com/atto-lang/atto-source.llvm/pull/2593) — Closed workers compile through atto-llvm with the pthread runtime and a bounded reply collector. Replay uses a separate C++ driver with ActorOwnedI64Heap. A missing startup assignment is rejected during lowering.
- [forge](https://github.com/atto-lang/atto-source.forge/pull/1373) — Generated C++ drives ScalarActor through its initializer, mailbox, turn heap and retirement APIs.
- [js](https://github.com/atto-lang/atto-source.js/pull/1428) — Generated trusted ESM uses a private linear memory slot per incarnation. The caller drives one turn at a time.
- [cranelift](https://github.com/atto-lang/atto-source.cranelift/pull/1171) — Generated Rust drives ActorGenerationV1 and ScalarActorV1. The local JIT experiment explicitly retires the actor on zero. It provides no AOT or supervisor certification.
- [rust](https://github.com/atto-lang/atto-source.rust/pull/44) — Generated Rust drives run_guest and exclusive leases on a serial schedule. The driver resets the counter on zero. This exercises the scalar machine only.
- [net](https://github.com/atto-lang/atto-source.net/pull/1294) — Generated C# uses ActorRuntime, a bootstrap turn, a readiness task and ActorNativeScalarState. The isolated variant selects ActorKind.Private.
- [rs](https://github.com/atto-lang/atto-source.rs/pull/2411) — Specialized Atto actors compile through attoc to Wasm. The counter driver must pass --nonzero-mail-v1 to encode its zero fault. Ordinary mail still permits zero. Replies must print once each in spawn order. Missing startup assignment fails during lowering.
- [wasm](https://github.com/atto-lang/atto-runtime.wasm/pull/1120) — The Node driver checks browser admission, private memories and turn counts. The linked counter gets a new instance on a guest division fault.
- [wasmtime](https://github.com/atto-lang/atto-source.wasmtime/pull/146) — The Python development driver uses Wasmtime 51 and a separate store per worker. This does not exercise the production sealed AOT host.

## Remaining targets

From the sibling checkout directory run `bash atto-compilers-parity-testing/actor-init/probe.sh` (or pass --short with abbreviated directory names). This requires OCaml, Clang, GHC, Lean with Lake, Zig 0.17, Cargo and Node.js.

- CompCert, GCC, Haskell, Lean, MLIR, OCaml, QBE and Zig ship version-only scaffolds. The probe requires the explicit unsupported capability diagnostic and exit 2.
- Mini excludes actors. HDL tests grouped spawn rejection. Strict realtime rejects the fixture during verification.
- The self-hosted Atto bootstrap is unverified. Its scalar seed build stopped on the legacy shift syntax before actor admission could be tested.

## Next implementation work

1. Move schema checking and ordered operand capture into each general frontend and carry typed slots through the native actor ABI. Extend tests to runtime-computed inputs, simultaneous spawns and resource bounds.
2. Require private scheduling evidence before accepting isoactor. Exercise real READY failure, retirement and repeated restart under each native supervisor.
3. Add these cases to backend CI alongside the unchanged Java reference. Qualify compiled artifacts separately under the execution policy before enabling a default path.
