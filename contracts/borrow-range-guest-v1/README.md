# Shared borrow-range guest parity v1
Source authority: atto-common-source, landed c51bdc7de84a734aeea37b07eadecd8cd650ebfe, stdlib/core/borrow_ranges.atto blob a5373903f6752c40b0e667a46a4654342bca5142. The generator never rewrites the shared library body. 32 assertions in one guest, a deliberately changed expectation (returns 1), and a type-invalid guest. Use fresh directories and check actual results. Host generator test is not guest evidence.

Java uses the linked Truffle developer runner (not Native Image); JS uses typed program-v2, not integer-only scalar-v1; rs uses emitted import-free Wasm. Native candidate adapters must report their actual execution mode; unsupported or rejected valid source is not a parity pass. None of this proves full ownership, lifetimes, synchronization or compiler refinement.

Previous independently executed JS and rs receipts: https://github.com/atto-co/atto-ci/actions/runs/49008279696 and https://github.com/atto-co/atto-ci/actions/runs/49008185977/job/150740677297 (public shared source; earlier harness). Exact new harness qualification is separate.

## Qualification snapshot (2026-12-12)
The initial canonical harness head `da5bcefca459e0d588fcc6ca4377da32c906db48` passed JS, rs, LLVM native AOT and Java linked Truffle in [run 49008768451](https://github.com/atto-co/atto-ci/actions/runs/49008768451); Forge emitted native assembly passed with the explicit C ABI adapter in [job 150743452830](https://github.com/atto-co/atto-ci/actions/runs/49009039930/job/150743452830). All use identical fixtures. Cranelift rejected positive source with E_PIPE_TOKEN_LIMIT; .NET main did not build. These are failures, not exclusions or passes. The source-owned workflow preserves the exact seven public compiler pins and reproduces the Forge adapter. Workflow changes require their own execution evidence. No private source is fetched.

## Bounded test harness revision
The monolithic fixture exceeded Cranelift's existing 512-token/function and 16-return-guard limits. Generate four eight-assertion pure functions with a four-guard main; all backends receive identical sharded source and the library bytes are unchanged. A failure propagates its original 1..32 index; wrong-expectation control returns 1. No compiler limit is changed. The .NET pin now targets the repaired #1047 branch (323915228d05); its earlier monolithic corpus passed [49009544609](https://github.com/atto-co/atto-ci/actions/runs/49009544609). New grouped fixture qualification is independent of those historical receipts. This pin is not main or release certification.

## Additional execution host candidate
The Worker adapter runs the exact rs-emitted bytes in the actual atto-source.wasm disposable Node worker, with bound digests, bounded memory and no host imports. It requires real execution and rejects digest mismatch. This is separate host qualification, not an eighth source compiler. No browser or Wasmtime claim.
