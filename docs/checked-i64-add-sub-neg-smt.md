# Checked signed i64 overflow predicates (symbolic reference model)

For addition, subtraction and unary negation, a signed 65-bit intermediate exactly represents the mathematical result of any signed i64 inputs. The reference overflow condition is inequality between that intermediate and the sign extension of the low 64 bits.

The SMT-LIB file proves that the standard sign-bit addition/subtraction guards and the signed-minimum negation guard equal this reference for all bit-vector inputs. It checks the negation of each equality and requires UNSAT. Three SAT controls detect unconditional wrapping, the incorrect same-sign subtraction rule, and omission of the minimum-negation guard.

Reproduce with `z3 formal/checked-i64-add-sub-neg.smt2`; exact expected sequence: unsat, unsat, unsat, sat, sat, sat. A missing line, unknown, unexpected result or solver failure is not a passing proof.

Local solver execution: Z3 4.13.3.0, using its SMT-LIB evaluation API. The six-query sequence matched. This proves the reference predicates symbolically over the full bit width, not any actual compiler's lowering, multiplication/division, runtime trap mapping, or guest ABI. Backend-specific refinement obligations remain open.

## Division exceptional domain

The additional QF_LIA model in `formal/checked-i64-division-domain.smt2` uses an overapproximation of the magnitude of a mathematical truncating quotient. For nonzero divisors, its magnitude is at most the dividend magnitude; for absolute divisor one it is equal; for absolute divisor at least two, twice the quotient magnitude is at most the dividend magnitude. Its sign follows the operand signs. Every real truncating quotient satisfies these elementary bounds.

Over this superset the solver proves that the overflow exception is exactly signed MIN divided by minus one, that overflow and division by zero are disjoint, and that nonexceptional quotients are representable. It does not prove the exact quotient algorithm or machine lowering. The expected six-query output is again three UNSAT followed by three SAT. Both exact proof blobs were executed locally with Z3 4.13.3.0 and verified against the committed blob IDs. Multiplication and backend-specific refinement remain open.


## Product representability

Two signed i64 operand magnitudes are at most 2^63, so their exact product magnitude is at most 2^126 and fits signed i128. For any i128 word, the SMT model proves that signed i64 range overflow is equivalent to a high half different from the sign fill of the low half, and equivalent to failed sign-extension round trip. The proof applies to an exact widened product; correctness of a backend's product calculation is a separate obligation.

`formal/checked-i64-product-representability.smt2` executed locally using Z3 4.13.3.0: UNSAT, UNSAT, SAT, SAT, SAT. The three defective guards are unconditional wrapping, rejecting all negative high halves, and accepting either sign-filled high half without checking the low sign. Executed blob c3b87d3729bdcaa532c64c7309960da423e576ce; SHA256 0dcc1ff10691249eccfc54eb32020b3786d04695cfc89677571b59821489fc24. Exact full-width representability, not multiplication instruction refinement.
