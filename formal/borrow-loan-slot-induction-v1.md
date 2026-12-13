# Aggregate loan-slot induction v1

Companion to landed atto-common-source #333 and parity #113 (compiled scalar predicates), not a replacement for the typed ownership checker. The mathematical transition models an already authenticated, serialized operation against one live owner, a reader count capped at 1024 and a writer flag. Queued-writer count is a nonnegative input; no queue scheduling, fairness or liveness theorem. Release authentication is assumed. The model explicitly composes owner liveness with scalar read/write admission. This is a reference composition, not a newly specified runtime API.

Base and arbitrary single-step invariant imply inductive preservation under those assumptions. Six actual single-definition mutations challenge capacity, writer exclusion, queued writer, liveness, move exclusion and underflow. Solver must return exactly seven valid responses per run; any unknown/timeout/error fails. Run rustc --edition=2021 -D warnings formal/borrow-loan-slot-induction-v1.rs -o /tmp/loan-proof then /tmp/loan-proof with Z3 installed.

Related formal-verification #9 has broader token identity, cancellation and retirement models; this intentionally addresses only aggregate scalar accounting. No claim of compiler refinement, concurrency linearizability, lifetime safety or actual runtime implementation.
