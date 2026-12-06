; Abstract SysV stack-frame arithmetic for Forge portable scalar wrappers.
; Assumes normal ABI entry (rsp % 16 = 8), a valid caller-owned out pointer,
; and sufficient mapped stack. No machine-code, pointer provenance, or OS proof.
(set-logic QF_LIA)
(declare-const entry Int)
(assert (>= entry 4096))
(assert (= (mod entry 16) 8))
(define-fun consumerCall () Int (- entry 24))
(define-fun providerCall () Int (- entry 8))
; The scratch i64 occupies [consumerCall, consumerCall+8).
; Call pushes an 8-byte return address below consumerCall; caller return is
; [entry,entry+8). Provider saves its output pointer in [providerCall,entry).
(push)
(assert (or (distinct (mod consumerCall 16) 0) (distinct (mod providerCall 16) 0)))
(check-sat)
(pop)
(push)
(assert (or (> (+ consumerCall 8) entry) (> (- consumerCall 8) consumerCall)
            (> (+ (- consumerCall 8) 8) consumerCall)))
(check-sat)
(pop)
(push)
(assert (or (distinct (+ consumerCall 24) entry) (distinct (+ providerCall 8) entry)
            (> (+ providerCall 8) entry)))
(check-sat)
(pop)
; Both branch paths restore the same stack frame.
(declare-const failure Bool)
(push)
(assert (distinct (ite failure (+ consumerCall 24) (+ consumerCall 24)) entry))
(check-sat)
(pop)
; Wrong 16-byte subtraction leaves call misaligned.
(push)
(assert (distinct (mod (- entry 16) 16) 0))
(check-sat)
(pop)
; Wrong scratch placement at +24 aliases the caller return slot.
(push)
(assert (= (+ consumerCall 24) entry))
(check-sat)
(pop)
; Missing restoration on failure leaves a different stack pointer.
(push)
(assert failure)
(assert (distinct (ite failure consumerCall (+ consumerCall 24)) entry))
(check-sat)
(pop)
