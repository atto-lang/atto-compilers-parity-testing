# Integer actor startup across Atto compilers

The [proposal](https://github.com/atto-lang/atto-spec/pull/1181) gives a child one immutable startup snapshot. The caller selects every value explicitly. The child consumes its record once in on_start and keeps its own state. The [fixtures](https://github.com/atto-lang/atto-spec/pull/1182) and [Java implementation](https://github.com/atto-lang/atto-source.java/pull/3993) are the reference.

## Direct compiler and runtime checks

Run `python3 actor-init/native.py` against sibling checkouts. To fetch the public commits and verify the exact trees listed in [local-results.json](local-results.json), use `python3 actor-init/native.py --fetch --root /tmp/atto-startup-checkouts` with a new directory. Supply `--targets llvm c rs` to limit the run. The RS case includes both hosts. These commands compile and execute code from the selected repositories. Use trusted checkouts only.

| Target | Entry and evidence | Limits |
| --- | --- | --- |
| Java | Eight focused JUnit tests including a computed input, child spawn inside receive, lifecycle failure and supervised replay | Local pinned Truffle dependencies use interpreter fallback |
| C | attoc-c and checked C11 with a per-invocation serial FIFO | 16 children, 128 total messages |
| LLVM | atto-llvm and native pthread dispatch, including private startup copies | Local macOS execution uses emitted LLVM IR and Clang. Linux CI also exercises the ELF linker |
| RS | attoc to Wasm with typed actor_spawn_init and actor_init signatures | Requires updated hosts. Browser and Python Wasmtime development paths tested |
| Cranelift | ActorGenerationV1 compiles once and ScalarActorV1 binds named values per child | Host supplies operands. Four distinct startup projections per expression. JIT only |
| Forge | Stage-0 compiler, private input vector and first-turn failure cleanup | Host supplies slots in schema order. Uses stage-0 receiver syntax |
| JS | transpile_to_worker and transpile_actor_group with checked integer expressions | One trusted counter, routed DATA and one state field |
| NET | emit-actor-csharp compiled and ran snapshot.atto plus an isolated variant | One go message per worker. NativeAOT unverified |
| Rust | Single-use worker fused into scalar SSA, checked through run_guest | One reply. Native ELF execution requires Linux x86-64 |

C, LLVM and RS share [a program with computed inputs](scalar/native.atto) and a common CLI test. Their current native syntax covers a leading actor with 1–32 required int keys, a single state assignment, integer mail and grouped spawns in pub fnc main. The checker preserves the caller expression order while the generated helper maps values to schema slots. Each backend must produce the trace 24442, keep sibling results distinct in either delivery order, and reject 11 invalid programs without writing output.

The workflow checks out the pinned backend revisions for comparison. Each backend also has a separate source-local PR workflow. A PR run is distinct from a required branch protection check. The local run reports the actual Git identities and does not certify remote checks.

## Experimental runner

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

## Experimental paths and backend drafts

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

1. Extend the direct paths to general actor callers, multiple schemas, nonconstant handler state and the full resource bounds. Share more of the parser and diagnostic tests.
2. Verify isolated execution, READY failure, accounting, cleanup and repeated replacement using each runtime’s real supervisor.
3. Qualify Linux and AOT artifacts. Require passing source-local runs through the existing repository review process before merging.
