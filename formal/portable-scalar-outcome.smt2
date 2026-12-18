; Proposed portable scalar ABI: status 0 success, 1 overflow, 2 division by zero,
; 3 invalid or unknown outcome. Only success commits the i64 result.
; Forge and Cranelift status normalization, NOT an LLVM trap adapter.
; Assume genuine typed provider and a completed call. No native loader refinement.
(set-logic QF_BV)
(declare-const fault (_ BitVec 2))
(declare-const value (_ BitVec 64))
(declare-const prior (_ BitVec 64))
(declare-const tag (_ BitVec 64))
(declare-const foreignEffect (_ BitVec 64))
(declare-const foreignStatus (_ BitVec 32))
(define-fun zero () (_ BitVec 32) #x00000000)
(define-fun overflow () (_ BitVec 32) #x00000001)
(define-fun division () (_ BitVec 32) #x00000002)
(define-fun invalid () (_ BitVec 32) #x00000003)
(define-fun clif ((s (_ BitVec 32))) (_ BitVec 32)
 (ite (= s zero) zero (ite (= s overflow) overflow (ite (= s division) division invalid))))
(define-fun forge ((t (_ BitVec 64)) (e (_ BitVec 64))) (_ BitVec 32)
 (ite (= e #x0000000000010001) overflow
 (ite (= e #x0000000000010002) division
 (ite (and (= e #x0000000000000000) (= t #x0000000000000000)) zero invalid))))
(define-fun commit ((s (_ BitVec 32))) (_ BitVec 64) (ite (= s zero) value prior))
(define-fun knownClif () (_ BitVec 32)
 (ite (= fault #b00) zero (ite (= fault #b01) overflow (ite (= fault #b10) division invalid))))
(define-fun knownForge () (_ BitVec 64)
 (ite (= fault #b00) #x0000000000000000
 (ite (= fault #b01) #x0000000000010001
 (ite (= fault #b10) #x0000000000010002 #x000000000000ffff))))
; All modeled fault classes normalize identically and commit the same value.
(push)
(assert (or (distinct (clif knownClif) (forge #x0000000000000000 knownForge))
 (distinct (commit (clif knownClif)) (commit (forge #x0000000000000000 knownForge)))))
(check-sat)
(pop)
; No nonzero Forge effect and no nonzero integer tag can produce success.
(push)
(assert (or (distinct tag #x0000000000000000) (distinct foreignEffect #x0000000000000000)))
(assert (= (forge tag foreignEffect) zero))
(check-sat)
(pop)
; All unknown Cranelift statuses fail closed.
(push)
(assert (and (distinct foreignStatus zero) (distinct foreignStatus overflow) (distinct foreignStatus division)))
(assert (distinct (clif foreignStatus) invalid))
(check-sat)
(pop)
; Failed normalized result cannot replace prior output.
(push)
(assert (distinct (forge tag foreignEffect) zero))
(assert (distinct (commit (forge tag foreignEffect)) prior))
(check-sat)
(pop)
; Omit tag gate: a malformed integer tag admits a value.
(push)
(assert (distinct tag #x0000000000000000))
(assert (= foreignEffect #x0000000000000000))
(assert (distinct value prior))
(assert (distinct (commit (forge tag foreignEffect)) value))
(check-sat)
(pop)
; Wrongly narrowing 64-bit effect to 32 bits could turn an unknown effect into success.
(push)
(assert (= tag #x0000000000000000))
(assert (= foreignEffect #x0000000100000000))
(assert (= ((_ extract 31 0) foreignEffect) zero))
(assert (= (forge tag foreignEffect) invalid))
(check-sat)
(pop)
; Positive control: full-width success value passes.
(push)
(assert (= tag #x0000000000000000))
(assert (= foreignEffect #x0000000000000000))
(assert (= value #x0000000100000002))
(assert (= (commit (forge tag foreignEffect)) value))
(check-sat)
(pop)
