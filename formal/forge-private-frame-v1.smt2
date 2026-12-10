; Mathematical model of Forge private x86-64 frame layout, max 16 args.
; Distances below RBP, bytes; incoming stack arguments above RBP.
(set-logic QF_LIA)
(declare-const a Int)
(declare-const n Int)
(declare-const p Int)
(declare-const v Int)
(declare-const w Int)
(declare-const k Int)
(assert (and (<= 0 a) (<= a 16) (<= 1 n) (<= n 256)))
(define-fun slots () Int (ite (> a 8) a 8))
(define-fun depth () Int (* 8 (+ slots 1)))
(define-fun local () Int (* 8 (+ slots 1 n)))
(define-fun aligned () Int (* 16 (div (+ local 15) 16)))
(define-fun outgoing () Int (* 16 (div (+ (* 8 (ite (> a 4) (- a 4) 0)) 15) 16)))
(define-fun param ((i Int)) Int (* 8 (+ i 1)))
(define-fun value ((i Int)) Int (* 8 (+ slots 2 i)))
; parameter/depth and value/depth byte ranges are disjoint.
(push) (assert (and (<= 0 p) (< p a))) (assert (> (param p) (- depth 8))) (check-sat) (pop)
(push) (assert (and (<= 0 v) (< v n))) (assert (< (value v) (+ depth 8))) (check-sat) (pop)
; every value fits the frame; distinct values have distinct slots.
(push) (assert (and (<= 0 v) (< v n))) (assert (> (value v) aligned)) (check-sat) (pop)
(push) (assert (and (<= 0 v) (< v n) (<= 0 w) (< w n) (distinct v w))) (assert (= (value v) (value w))) (check-sat) (pop)
; aligned frame and outgoing allocation, with less than 16 bytes padding.
(push) (assert (or (distinct (mod aligned 16) 0) (< aligned local) (>= (- aligned local) 16) (distinct (mod outgoing 16) 0))) (check-sat) (pop)
; each stack argument fits caller area; return-address + saved-RBP shift.
(push) (assert (and (<= 4 k) (< k a))) (assert (> (* 8 (- k 3)) outgoing)) (check-sat) (pop)
(push) (assert (and (<= 4 k) (< k a))) (assert (distinct (+ 16 (* 8 (- k 4))) (+ 8 8 (* 8 (- k 4))))) (check-sat) (pop)
; old <=8-argument layout is byte-identical.
(push) (assert (<= a 8)) (assert (or (distinct depth 72) (distinct aligned (* 16 (div (+ (* 8 (+ n 9)) 15) 16))))) (check-sat) (pop)
; old fixed depth offset collides with the ninth argument.
(push) (assert (and (<= 0 p) (< p a))) (assert (= (param p) 72)) (check-sat) (pop)
; retaining the old frame reservation is insufficient for some wide calls.
(push) (assert (and (<= 0 v) (< v n))) (assert (> (value v) (* 16 (div (+ (* 8 (+ n 9)) 15) 16)))) (check-sat) (pop)
