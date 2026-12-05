; Abstract generation lifetime model. One atomic transition at a time.
; This proves inductive safety under the trusted transition contract,
; not OS loader implementation, memory ordering, or liveness.
(set-logic QF_LIA)
(declare-const leases Int)
(declare-const loaded Bool)
(declare-const retired Bool)
(declare-const action Int)
; 0 acquire, 1 release, 2 retire, 3 unload, 4 no-op
(define-fun invariant ((n Int) (l Bool) (r Bool)) Bool
  (and (>= n 0) (=> (> n 0) l) (=> (not l) (and r (= n 0)))))
(assert (invariant leases loaded retired))
(assert (and (<= 0 action) (<= action 4)))
(define-fun acquire () Bool (and (= action 0) loaded (not retired)))
(define-fun release () Bool (and (= action 1) (> leases 0)))
(define-fun retire () Bool (and (= action 2) loaded))
(define-fun unload () Bool (and (= action 3) loaded retired (= leases 0)))
(define-fun nextLeases () Int (+ leases (ite acquire 1 0) (ite release (- 1) 0)))
(define-fun nextLoaded () Bool (and loaded (not unload)))
(define-fun nextRetired () Bool (or retired retire))
; Inductive invariant for arbitrary nonnegative lease count.
(push)
(assert (not (invariant nextLeases nextLoaded nextRetired)))
(check-sat)
(pop)
; A retirement is monotone; no new pin of retired generation.
(push)
(assert retired)
(assert (or acquire (not nextRetired) (> nextLeases leases)))
(check-sat)
(pop)
; Existing lease prevents unload, even on a retired generation.
(push)
(assert (> leases 0))
(assert (not nextLoaded))
(check-sat)
(pop)
; No resurrection once the generation has been unloaded.
(push)
(assert (not loaded))
(assert (or nextLoaded (> nextLeases 0)))
(check-sat)
(pop)
; Positive control: live generation can acquire.
(push)
(assert loaded)(assert (not retired))(assert (= leases 0))(assert (= action 0))
(assert (= nextLeases 1))
(check-sat)
(pop)
; Positive control: retired generation can unload when quiescent.
(push)
(assert loaded)(assert retired)(assert (= leases 0))(assert (= action 3))
(assert (not nextLoaded))
(check-sat)
(pop)
; Mutant: unload omits lease count check; safety counterexample exists.
(push)
(assert loaded)(assert retired)(assert (> leases 0))(assert (= action 3))
(assert (not (invariant nextLeases false nextRetired)))
(check-sat)
(pop)
; Mutant: acquire omits retired gate; retired generation gains new lease.
(push)
(assert loaded)(assert retired)(assert (= action 0))
(assert (> (+ leases 1) leases))
(check-sat)
(pop)
; Mutant: release omits nonzero guard; count underflows.
(push)
(assert (= action 1))(assert (= leases 0))
(assert (not (invariant (- leases 1) loaded retired)))
(check-sat)
(pop)
