use std::ffi::{c_char, c_void, CStr, CString};
type Ptr = *mut c_void;
extern "C" {
    fn Z3_mk_config() -> Ptr;
    fn Z3_mk_context(cfg: Ptr) -> Ptr;
    fn Z3_del_config(cfg: Ptr);
    fn Z3_eval_smtlib2_string(ctx: Ptr, s: *const c_char) -> *const c_char;
    fn Z3_del_context(ctx: Ptr);
}
fn verify(s: &str, expected: &[&str]) {
    let smt = CString::new(s).unwrap();
    // SAFETY: context and config are owned here. Copy the result before deleting its context.
    let result = unsafe {
        let cfg = Z3_mk_config();
        assert!(!cfg.is_null());
        let ctx = Z3_mk_context(cfg);
        Z3_del_config(cfg);
        assert!(!ctx.is_null());
        let p = Z3_eval_smtlib2_string(ctx, smt.as_ptr());
        assert!(!p.is_null());
        let owned = CStr::from_ptr(p).to_owned();
        Z3_del_context(ctx);
        owned
    };
    assert_eq!(
        result
            .to_str()
            .unwrap()
            .split_whitespace()
            .collect::<Vec<_>>(),
        expected,
        "{s}"
    );
}
fn check(expr: &str) -> String {
    format!("(push) (assert {expr}) (check-sat) (pop)\n")
}
fn prove(w: u32) {
    let b = w.next_multiple_of(8);
    let stride = (b + 10 * w).next_multiple_of(8);
    let pred = w - 1;
    let mut d = format!(
        "(set-option :timeout 3000)
(set-logic QF_LIA)
(declare-const n Int)
(declare-const r Int)
(declare-const s Int)
(assert (and (<= 0 r) (< r n) (<= 0 s) (< s n)))
(define-fun lane ((i Int)) Int (mod i {w}))
(define-fun tile ((i Int)) Int (div i {w}))
(define-fun bytes () Int (* {stride} (div (+ n {pred}) {w})))\n"
    );
    let mut q = check(&format!("(distinct r (+ (* {w} (tile r)) (lane r)))"));
    let fields = [(0, 1), (b, 8), (b + 8 * w, 2)];
    for (i, (base, size)) in fields.iter().enumerate() {
        d+=&format!("(define-fun f{i} ((i Int)) Int (+ (* {stride} (tile i)) {base} (* {size} (lane i))))\n");
        q += &check(&format!(
            "(or (< (f{i} r) 0) (> (+ (f{i} r) {size}) bytes) (distinct (mod (f{i} r) {size}) 0))"
        ));
        for (j, (_, other)) in fields.iter().enumerate() {
            let distinct = if i == j { "(distinct r s)" } else { "true" };
            q+=&check(&format!("(and {distinct} (< (f{i} r) (+ (f{j} s) {other})) (< (f{j} s) (+ (f{i} r) {size})))"));
        }
    }
    for lemma in [
        format!("(< (tile r) (div (+ n {pred}) {w}))"),
        format!("(and (<= 0 (lane r)) (< (lane r) {w}) (<= 0 (lane s)) (< (lane s) {w}))"),
        "(or (= r s) (distinct (tile r) (tile s)) (distinct (lane r) (lane s)))".into(),
    ] {
        verify(&(d.clone() + &check(&format!("(not {lemma})"))), &["unsat"]);
        d += &format!("(assert {lemma})\n");
    }
    let control = if w > 1 {
        format!("(>= (f0 r) (* {stride} (div n {w})))")
    } else {
        format!("(>= (f0 r) (- bytes {stride}))")
    };
    q += &check(&control);
    q += &check(&format!("(and (= r s) (= (+ (f0 r) {b}) (f1 s)))"));
    let mut e = vec!["unsat"; 13];
    e.extend(["sat", "sat"]);
    verify(&(d + &q), &e);
}
fn main() {
    for i in 0..11 {
        prove(1 << i)
    }
    println!("176 UNSAT, 22 SAT");
}
