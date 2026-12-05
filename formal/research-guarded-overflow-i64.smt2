; Abstract checked-i64 conditional lowering: value and fault are observable.
; No compiler refinement, evaluation effects, or native trap ABI is assumed.
; Expected checks: 8 UNSAT followed by 5 SAT mutation controls.
(set-logic QF_BV)
(set-option :timeout 5000)
(declare-const a (_ BitVec 64))
(declare-const b (_ BitVec 64))
(declare-const safe (_ BitVec 64))
(declare-const select_danger Bool)
(declare-const op (_ BitVec 2))
(define-fun add64 () (_ BitVec 64) (bvadd a b))
(define-fun sub64 () (_ BitVec 64) (bvsub a b))
(define-fun mul64 () (_ BitVec 64) (bvmul a b))
(define-fun add_wide () (_ BitVec 65) (bvadd ((_ sign_extend 1) a) ((_ sign_extend 1) b)))
(define-fun sub_wide () (_ BitVec 65) (bvsub ((_ sign_extend 1) a) ((_ sign_extend 1) b)))
(define-fun mul_wide () (_ BitVec 128) (bvmul ((_ sign_extend 64) a) ((_ sign_extend 64) b)))
(define-fun add_fault () Bool (distinct add_wide ((_ sign_extend 1) ((_ extract 63 0) add_wide))))
(define-fun sub_fault () Bool (distinct sub_wide ((_ sign_extend 1) ((_ extract 63 0) sub_wide))))
(define-fun mul_fault () Bool (distinct ((_ extract 127 64) mul_wide) (ite (= ((_ extract 63 63) mul_wide) #b1) #xffffffffffffffff #x0000000000000000)))
(define-fun add_sign_fault () Bool (and (= ((_ extract 63 63) a) ((_ extract 63 63) b)) (distinct ((_ extract 63 63) add64) ((_ extract 63 63) a))))
(define-fun sub_sign_fault () Bool (and (distinct ((_ extract 63 63) a) ((_ extract 63 63) b)) (distinct ((_ extract 63 63) sub64) ((_ extract 63 63) a))))
; Restrict operation tag; reference uses wide arithmetic and guarded outcome.
(assert (bvule op #b10))
(define-fun fault () Bool (ite (= op #b00) add_fault (ite (= op #b01) sub_fault mul_fault)))
(define-fun value () (_ BitVec 64) (ite (= op #b00) add64 (ite (= op #b01) sub64 mul64)))
(define-fun observed_fault () Bool (and select_danger fault))
(define-fun observed_value () (_ BitVec 64) (ite select_danger value safe))
; 1/2: independent sign-based add/sub detection equals widened arithmetic.
(push)(assert (distinct add_fault add_sign_fault))(check-sat)(pop)
(push)(assert (distinct sub_fault sub_sign_fault))(check-sat)(pop)
; 3: high-half sign-extension test equivalent to signed representability.
(push)(assert (distinct mul_fault (or (bvslt mul_wide #xffffffffffffffff8000000000000000) (bvsgt mul_wide #x00000000000000007fffffffffffffff))))(check-sat)(pop)
; 4/5: unselected dangerous expression cannot fault or alter safe value.
(push)(assert (not select_danger))(assert observed_fault)(check-sat)(pop)
(push)(assert (not select_danger))(assert (distinct observed_value safe))(check-sat)(pop)
; 6/7/8: selected fault is preserved; selected safe result is preserved.
(push)(assert select_danger)(assert fault)(assert (not observed_fault))(check-sat)(pop)
(push)(assert select_danger)(assert (not fault))(assert observed_fault)(check-sat)(pop)
(push)(assert select_danger)(assert (not fault))(assert (distinct observed_value value))(check-sat)(pop)
; Mutation controls: fixed operands make all witnesses easy to reproduce.
; Eager trap in dead branch: one witness per operation.
(push)(assert (= op #b00))(assert (= a #x7fffffffffffffff))(assert (= b #x0000000000000001))(assert (not select_danger))(assert (distinct fault observed_fault))(check-sat)(pop)
(push)(assert (= op #b01))(assert (= a #x8000000000000001))(assert (= b #x0000000000000002))(assert (not select_danger))(assert (distinct fault observed_fault))(check-sat)(pop)
(push)(assert (= op #b10))(assert (= a #x7fffffffffffffff))(assert (= b #x0000000000000002))(assert (not select_danger))(assert (distinct fault observed_fault))(check-sat)(pop)
; Silent wrap (selected overflow), and inverted guard (safe result corrupted).
(push)(assert (= op #b00))(assert (= a #x7fffffffffffffff))(assert (= b #x0000000000000001))(assert select_danger)(assert observed_fault)(check-sat)(pop)
(push)(assert (= op #b00))(assert (= a #x0000000000000001))(assert (= b #x0000000000000001))(assert (= safe #x000000000000002a))(assert (not select_danger))(assert (distinct observed_value value))(check-sat)(pop)
