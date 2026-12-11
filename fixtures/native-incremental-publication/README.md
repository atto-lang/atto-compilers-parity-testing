# Shared native publication qualification

One byte-identical closed scalar Atto corpus drives Forge, LLVM and Cranelift.
Run the temporary test adapter against a clean pinned compiler checkout:
`cargo run --locked --bin native_publication_parity -- BACKEND CHECKOUT SHA [scalar|named|boolean]`.
The adapter accepts either exact historical or rustfmt-normalized Rust test module anchor and rejects ambiguous anchors. The fixture byte hashes and all transactional checks remain mandatory.
The adapter uses the compiler's existing native test helpers, not a substitute
interpreter or a JIT. Rust test-only source is restored after execution; the
receipt therefore qualifies the pinned implementation plus this explicit harness,
not an unmodified source-owned CI run. Record both fixture and compiler commits.

The sequence is cold, six declaration permutations, invalid source, rejected
edited candidate after real native execution, prior warm recovery, accepted
edit, warm checked hit, and cold rebuild. Each successful validation executes
the native program. Forge/LLVM have an additional entry partition; Cranelift
has three. Do not compare object bytes across different machine code emitters.
LLVM compares observable guest results rather than executable byte equality.

The SMT model proves abstract output agreement under assumed common source
semantics and sound exact-key reuse, preservation of both cache invariants,
and failure rollback. It does not prove actual partition-key sufficiency,
compiler lowering refinement, durable transactions or general zero-GC behavior.

Additional fixture selectors `named` and `boolean` exercise reversed named argument order with duplicate-binding rejection, and typed Boolean conditional parameters with integer argument rejection. Each repeats the full transactional sequence. The typed-binding SMT model proves abstract permutation equivalence and admission predicates, not parser or ABI refinement.
