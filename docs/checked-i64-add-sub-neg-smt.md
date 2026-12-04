# Checked signed i64 overflow predicates (symbolic reference model)

For addition, subtraction and unary negation, a signed 65-bit intermediate exactly represents the mathematical result of any signed i64 inputs. The reference overflow condition is inequality between that intermediate and the sign extension of the low 64 bits.

The SMT-LIB file proves that the standard sign-bit addition/subtraction guards and the signed-minimum negation guard equal this reference for all bit-vector inputs. It checks the negation of each equality and requires UNSAT. Three SAT controls detect unconditional wrapping, the incorrect same-sign subtraction rule, and omission of the minimum-negation guard.

Reproduce with `z3 formal/checked-i64-add-sub-neg.smt2`; exact expected sequence: unsat, unsat, unsat, sat, sat, sat. A missing line, unknown, unexpected result or solver failure is not a passing proof.

Local solver execution: Z3 4.13.3.0, using its SMT-LIB evaluation API. The six-query sequence matched. This proves the reference predicates symbolically over the full bit width, not any actual compiler's lowering, multiplication/division, runtime trap mapping, or guest ABI. Backend-specific refinement obligations remain open.

## Division exceptional domain

The additional QF_LIA model in `formal/checked-i64-division-domain.smt2` uses an overapproximation of the magnitude of a mathematical truncating quotient. For nonzero divisors, its magnitude is at most the dividend magnitude; for absolute divisor one it is equal; for absolute divisor at least two, twice the quotient magnitude is at most the dividend magnitude. Its sign follows the operand signs. Every real truncating quotient satisfies these elementary bounds.

Over this superset the solver proves that the overflow exception is exactly signed MIN divided by minus one, that overflow and division by zero are disjoint, and that nonexceptional quotients are representable. It does not prove the exact quotient algorithm or machine lowering. The expected six-query output is again three UNSAT followed by three SAT. Both exact proof blobs were executed locally with Z3 4.13.3.0 and verified against the committed blob IDs. Multiplication and backend-specific refinement remain open.
