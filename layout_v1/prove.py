"""Check linear integer arithmetic for fixed-width tiles using the Z3 C API."""
import ctypes as c
from ctypes.util import find_library

z = c.CDLL(find_library("z3") or "libz3.so.4")
ptr = c.c_void_p
z.Z3_mk_config.restype = ptr
z.Z3_mk_context.argtypes = [ptr]
z.Z3_mk_context.restype = ptr
z.Z3_eval_smtlib2_string.argtypes = [ptr, c.c_char_p]
z.Z3_eval_smtlib2_string.restype = c.c_char_p
z.Z3_del_context.argtypes = [ptr]
z.Z3_del_config.argtypes = [ptr]


def verify(smt, expected):
    cfg = z.Z3_mk_config()
    ctx = z.Z3_mk_context(cfg)
    z.Z3_del_config(cfg)
    try:
        result = z.Z3_eval_smtlib2_string(ctx, smt.encode()).decode().split()
        if result != expected:
            raise RuntimeError((result, expected, smt))
    finally:
        z.Z3_del_context(ctx)


def check(expr):
    return f"(push) (assert {expr}) (check-sat) (pop)\n"


def prove(w):
    b = 8*((w+7)//8)
    stride = 8*((b+10*w+7)//8)
    declarations = f"""
    (set-option :timeout 3000)
    (set-logic QF_LIA)
    (declare-const n Int)
    (declare-const r Int)
    (declare-const s Int)
    (assert (and (<= 0 r) (< r n) (<= 0 s) (< s n)))
    (define-fun lane ((i Int)) Int (mod i {w}))
    (define-fun tile ((i Int)) Int (div i {w}))
    (define-fun bytes () Int (* {stride} (div (+ n {w-1}) {w})))
    """
    queries = [f"(distinct r (+ (* {w} (tile r)) (lane r)))"]
    fields = [(0, 1), (b, 8), (b+8*w, 2)]
    for i, (base, size) in enumerate(fields):
        declarations += f"""
        (define-fun f{i} ((i Int)) Int (+ (* {stride} (tile i)) {base} (* {size} (lane i))))
        """
        queries.append(f"(or (< (f{i} r) 0) (> (+ (f{i} r) {size}) bytes) (distinct (mod (f{i} r) {size}) 0))")
        for j, (_, other) in enumerate(fields):
            distinct = "(distinct r s)" if i == j else "true"
            queries.append(f"(and {distinct} (< (f{i} r) (+ (f{j} s) {other})) (< (f{j} s) (+ (f{i} r) {size})))")
    # Prove auxiliary bounds before using them in the overlap checks.
    lemmas = [f"(< (tile r) (div (+ n {w-1}) {w}))",
              f"(and (<= 0 (lane r)) (< (lane r) {w}) (<= 0 (lane s)) (< (lane s) {w}))",
              "(or (= r s) (distinct (tile r) (tile s)) (distinct (lane r) (lane s)))"]
    for lemma in lemmas:
        verify(declarations + check(f"(not {lemma})"), ["unsat"])
        declarations += f"(assert {lemma})\n"
    # Controls remove partial-tile capacity and collapse the first field onto the second.
    controls = [f"(>= (f0 r) (* {stride} (div n {w})))" if w > 1 else f"(>= (f0 r) (- bytes {stride}))",
                f"(and (= r s) (= (+ (f0 r) {b}) (f1 s)))"]
    verify(declarations + "".join(map(check, queries + controls)),
           ["unsat"]*len(queries) + ["sat"]*len(controls))
    return len(queries)+len(lemmas), len(controls)


if __name__ == "__main__":
    counts = [prove(1 << i) for i in range(11)]
    print(sum(a for a, _ in counts), "UNSAT", sum(b for _, b in counts), "SAT")
