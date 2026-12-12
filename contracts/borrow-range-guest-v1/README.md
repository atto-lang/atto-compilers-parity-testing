# Shared borrow-range guest parity v1
Source authority: atto-common-source, landed c51bdc7de84a734aeea37b07eadecd8cd650ebfe, stdlib/core/borrow_ranges.atto blob a5373903f6752c40b0e667a46a4654342bca5142. The generator never rewrites the shared library body. 32 assertions in one guest, a deliberately changed expectation (returns 1), and a type-invalid guest. Use fresh directories and check actual results. Host generator test is not guest evidence.

Java uses the linked Truffle developer runner (not Native Image); JS uses typed program-v2, not integer-only scalar-v1; rs uses emitted import-free Wasm. Native candidate adapters must report their actual execution mode; unsupported or rejected valid source is not a parity pass. None of this proves full ownership, lifetimes, synchronization or compiler refinement.

Previous independently executed JS and rs receipts: https://github.com/atto-co/atto-ci/actions/runs/49008279696 and https://github.com/atto-co/atto-ci/actions/runs/49008185977/job/150740677297 (public shared source; earlier harness). Exact new harness qualification is separate.
