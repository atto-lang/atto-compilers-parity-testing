; Three concrete slots refine aggregate accounting for serialized operations.
; Exact authenticated owner and slot-generation checks are modeled; no concurrency,
; finite machine-generation overflow, cancellation, or runtime refinement claim.
(set-logic QF_AUFLIA)
(declare-const kinds (Array Int Int))
(declare-const generations (Array Int Int))
(declare-const slot Int)
(declare-const presented Int)
(declare-const same-owner Bool)
(declare-const live Bool)
(declare-const queued Int)
(declare-const op Int)
(define-fun count ((a (Array Int Int)) (k Int)) Int
  (+ (ite (= (select a 0) k) 1 0) (ite (= (select a 1) k) 1 0) (ite (= (select a 2) k) 1 0)))
(define-fun inv ((a (Array Int Int)) (l Bool)) Bool
  (and (<= 0 (select a 0) 2) (<= 0 (select a 1) 2) (<= 0 (select a 2) 2)
       (<= (count a 2) 1) (=> (> (count a 2) 0) (= (count a 1) 0))
       (=> (not l) (= (count a 0) 3))))
(assert (and (inv kinds live) (<= 0 op 3) (>= queued 0)
             (>= (select generations 0) 0) (>= (select generations 1) 0) (>= (select generations 2) 0)))
(define-fun index-ok () Bool (<= 0 slot 2))
(define-fun r () Int (count kinds 1))
(define-fun w () Int (count kinds 2))
(define-fun empty () Bool (and index-ok (= (select kinds slot) 0)))
(define-fun read-ok () Bool (and live empty (= w 0) (= queued 0)))
(define-fun write-ok () Bool (and live empty (= r 0) (= w 0)))
(define-fun release-ok () Bool (and live index-ok same-owner (distinct (select kinds slot) 0) (= presented (select generations slot))))
(define-fun move-ok () Bool (and live (= r 0) (= w 0)))
(define-fun read-event () Bool (and (= op 0) read-ok))
(define-fun write-event () Bool (and (= op 1) write-ok))
(define-fun release-event () Bool (and (= op 2) release-ok))
(define-fun move-event () Bool (and (= op 3) move-ok))
(define-fun admitted () Bool (or read-event write-event release-event move-event))
(define-fun after () (Array Int Int)
  (ite read-event (store kinds slot 1)
    (ite write-event (store kinds slot 2)
      (ite release-event (store kinds slot 0) kinds))))
(define-fun after-gen () (Array Int Int)
  (ite (or read-event write-event) (store generations slot (+ (select generations slot) 1)) generations))
(define-fun after-live () Bool (and live (not move-event)))
(define-fun aggregate-r () Int (+ r (ite read-event 1 0) (ite (and release-event (= (select kinds slot) 1)) (- 1) 0)))
(define-fun aggregate-w () Int (+ w (ite write-event 1 0) (ite (and release-event (= (select kinds slot) 2)) (- 1) 0)))
; concrete invariant
(push)(assert (not (inv after after-live)))(check-sat)(pop)
; concrete counts refine aggregate transition
(push)(assert (or (distinct (count after 1) aggregate-r) (distinct (count after 2) aggregate-w)))(check-sat)(pop)
; reject stale generation and foreign owner
(push)(assert (and release-event (distinct presented (select generations slot))))(check-sat)(pop)
(push)(assert (and release-event (not same-owner)))(check-sat)(pop)
; reused slot increments identity
(push)(assert (and (or read-event write-event) (<= (select after-gen slot) (select generations slot))))(check-sat)(pop)
; rejected op preserves all accounting/identity
(push)(assert (and (not admitted) (or (distinct after kinds) (distinct after-gen generations) (distinct after-live live))))(check-sat)(pop)
; queued writer excludes new reads
(push)(assert (and read-event (> queued 0)))(check-sat)(pop)
; out-of-range request cannot mutate slot array
(push)(assert (and (not index-ok) (or read-event write-event release-event)))(check-sat)(pop)
; non-vacuity: each valid event has a witness
(push)(assert read-event)(check-sat)(pop)
(push)(assert write-event)(check-sat)(pop)
(push)(assert release-event)(check-sat)(pop)
(push)(assert move-event)(check-sat)(pop)
