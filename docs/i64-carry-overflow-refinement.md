# Signed i64 carry-based overflow refinement

The full-width bit-vector model compares mathematical overflow (65-bit signed intermediate versus sign extension of its low 64 bits) with the XOR of carry into and out of bit 63. Subtraction is modeled as addition of the complemented subtrahend and carry-in one. Both mismatches are UNSAT; both unsigned-carry-only defective predicates are SAT.

Local execution via Z3 4.13.3.0 SMT-LIB API returned exactly unsat, unsat, sat, sat. Verified input Git blob 0007afed80366e58bae5b3dac557354716a5cc35, SHA256 15a52c9aa8feb61cc8738bb3386d9d2844280ff195d22df92166c27bed8b950c. Reproduce with z3 formal/i64-carry-overflow.smt2.

This establishes a mathematical carry-model refinement for addition/subtraction over the entire signed i64 domain. It is relevant to native overflow flag lowering, but does not prove CPU behavior, generated instructions, correct flag lifetime, actual trap wiring, or multiplication/division. Those need separate backend evidence.
