; Abstract aggregate serialized loan-slot accounting; not a runtime refinement.
(set-logic QF_LIA)
(declare-const cap Int)
(declare-const readers Int)
(declare-const queued Int)
(declare-const writer Bool)
(declare-const live Bool)
(declare-const op Int)
(define-fun valid ((r Int) (w Bool) (l Bool)) Bool
  (and (<= 0 r cap) (=> w (= r 0)) (=> (not l) (and (= r 0) (not w)))))
(assert (and (<= 1 cap 1024) (>= queued 0) (<= 0 op 5) (valid readers writer live)))
; Acquisition predicates mirror the common-source scalar policy, plus owner liveness.
; Releases are authenticated by assumption; this model does not encode token identity.
(define-fun read-admit () Bool (and live (< readers cap) (not writer) (= queued 0)))
(define-fun write-admit () Bool (and live (= readers 0) (not writer)))
(define-fun move-admit () Bool (and live (= readers 0) (not writer)))
(define-fun read-release () Bool (> readers 0))
(define-fun write-release () Bool writer)
(define-fun admit () Bool
  (or (and (= op 0) read-admit) (and (= op 1) write-admit)
      (and (= op 2) read-release) (and (= op 3) write-release)
      (and (= op 4) move-admit)))
(define-fun next-readers () Int
  (ite (and admit (= op 0)) (+ readers 1) (ite (and admit (= op 2)) (- readers 1) readers)))
(define-fun next-writer () Bool
  (ite (and admit (= op 1)) true (ite (and admit (= op 3)) false writer)))
(define-fun next-live () Bool (and live (not (and admit (= op 4)))))
; Base case for a newly live owner.
(push)
(assert (not (valid 0 false true)))
(check-sat)
(pop)
; One-step induction: all allowed events preserve capacity, exclusivity and dead-owner emptiness.
(push)
(assert (not (valid next-readers next-writer next-live)))
(check-sat)
(pop)
; Rejection/no-op preserves all three accounting fields.
(push)
(assert (and (not admit) (or (distinct next-readers readers) (distinct next-writer writer) (distinct next-live live))))
(check-sat)
(pop)
; A queued writer blocks new reader admission, regardless of capacity.
(push)
(assert (and (= op 0) (> queued 0) admit))
(check-sat)
(pop)
; No operation can acquire or move a dead owner.
(push)
(assert (and (not live) admit))
(check-sat)
(pop)
; A successful move cannot leave a loan behind.
(push)
(assert (and (= op 4) admit (or (distinct next-readers 0) next-writer next-live)))
(check-sat)
(pop)
; A read release must not underflow the count.
(push)
(assert (< next-readers 0))
(check-sat)
(pop)
