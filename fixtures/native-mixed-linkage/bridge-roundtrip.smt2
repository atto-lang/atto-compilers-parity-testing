; Abstract refinement obligations for the C bridge fixture.
; C implementation and native execution separately tested; not a proof of C memory safety.
(set-logic QF_BV)
(define-fun normC ((s (_ BitVec 32))) (_ BitVec 32)
  (ite (bvule s #x00000002) s #x00000003))
(define-fun toF ((s (_ BitVec 32))) (_ BitVec 64)
  (ite (= s #x00000000) #x0000000000000000
    (ite (= s #x00000001) #x0000000000010001
      (ite (= s #x00000002) #x0000000000010002 #x0000000000010003))))
(define-fun normF ((t (_ BitVec 64)) (e (_ BitVec 64))) (_ BitVec 32)
  (ite (= e #x0000000000010001) #x00000001
    (ite (= e #x0000000000010002) #x00000002
      (ite (and (= t #x0000000000000000) (= e #x0000000000000000)) #x00000000 #x00000003))))
(declare-const clif (_ BitVec 32))
(declare-const tag (_ BitVec 64))
(declare-const effect (_ BitVec 64))
(declare-const value (_ BitVec 64))
(declare-const prior (_ BitVec 64))
(define-fun resultC ((s (_ BitVec 32))) (_ BitVec 64)
  (ite (= s #x00000000) value prior))
(define-fun resultF ((s (_ BitVec 32))) (_ BitVec 64)
  (ite (= s #x00000000) value #x0000000000000000))
; For every bit pattern, a trip through Forge returns canonical Clif status.
(push)
(assert (distinct (normF #x0000000000000000 (toF (normC clif))) (normC clif)))
(check-sat)
(pop)
; For every Forge outcome, roundtrip preserves its canonical class.
(push)
(assert (distinct (normF #x0000000000000000 (toF (normC (normF tag effect)))) (normF tag effect)))
(check-sat)
(pop)
; Foreign failure never changes Clif output.
(push)
(assert (distinct (normF tag effect) #x00000000))
(assert (distinct (resultC (normF tag effect)) prior))
(check-sat)
(pop)
; Forge failure carries zero value and nonzero effect.
(push)
(assert (distinct (normC clif) #x00000000))
(assert (or (distinct (resultF (normC clif)) #x0000000000000000) (= (toF (normC clif)) #x0000000000000000)))
(check-sat)
(pop)
; Success preserves every signed 64-bit value in either direction.
(push)
(assert (= clif #x00000000))(assert (= tag #x0000000000000000))(assert (= effect #x0000000000000000))
(assert (or (distinct (resultC (normF tag effect)) value) (distinct (resultF (normC clif)) value)))
(check-sat)
(pop)
; Mutation controls: incorrectly map an unknown status to success.
(push)
(assert (bvugt clif #x00000002))(assert (distinct value prior))
(assert (distinct (resultC (normC clif)) (resultC #x00000000)))
(check-sat)
(pop)
; Omitting tag check admits malformed success.
(push)
(assert (distinct tag #x0000000000000000))(assert (= effect #x0000000000000000))
(assert (distinct (normF tag effect) (normF #x0000000000000000 effect)))
(check-sat)
(pop)
; Narrowing foreign effect to 32 bits loses a genuine failure.
(push)
(assert (= tag #x0000000000000000))(assert (= effect #x0000000100000000))
(assert (distinct (normF tag effect) (normF tag ((_ zero_extend 32) ((_ extract 31 0) effect)))))
(check-sat)
(pop)
