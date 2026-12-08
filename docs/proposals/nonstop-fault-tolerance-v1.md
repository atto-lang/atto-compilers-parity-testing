# Distributed actor conformance matrix

Status: proposed; not implemented or qualified.

## Scope

Define backend-neutral JSON fixtures for identity, epochs, checkpoint format, journal replay, mailbox bounds, cancellation and recovery. Compare observable traces with normalized nondeterminism. Cover Java, Rust, LLVM, Forge, .NET, Cranelift, Wasm, JS and Wasmtime where supported; unsupported is explicit, never pass. Keep AOT and JIT evidence separate.

## Acceptance criteria

Require exact-head executed positive and negative tests; zero-step/no-runner is NOT_EXECUTED. Include stale epoch, duplicate message, partition and corrupted checkpoint controls.

## Integration

Coordinate with atto-spec, atto-common-source, atto-durable-objects.atto, atto-db, atto-deploy-stack.rs, atto-formal-verification and atto-compilers-parity-testing. Preserve bounded memory, cancellation cleanup and zero-GC-capable AOT where applicable. No production guarantee until implementation and exact-head qualification.


## Distributed state fixture obligations (DS01–DS12)

Extend the existing same-source harness in [#41](https://github.com/atto-lang/atto-compilers-parity-testing/pull/41); do not create a competing source fixture format. The [durable-state #16](https://github.com/atto-lang/atto-durable-objects.atto/pull/16) bounded migration model provides an independent abstract oracle, not a compiler receipt.

| ID | Injected condition | Required observation |
| --- | --- | --- |
| DS01 | One durable acknowledgment of three voters | No successful commit; no state or outbox change |
| DS02 | Two acknowledgments from the same voter | Reject duplicate voter |
| DS03 | Certificate for different scope, command, epoch, or payload | Reject before publication |
| DS04 | Old owner still alive after transfer | Reject stale epoch at storage boundary |
| DS05 | Retry same command and same payload after reply loss | Original durable result; no second effect |
| DS06 | Retry same command with different payload | Conflict; unchanged state |
| DS07 | Snapshot from another actor incarnation | Reject; unchanged ownership |
| DS08 | Destination snapshot behind committed index | Reject migration; no epoch advance |
| DS09 | Snapshot image corrupt or truncated | Reject before allocation/publication |
| DS10 | Valid destination snapshot and committed migration | Strictly higher epoch; identical state and receipt/outbox history |
| DS11 | Crash after local append but before quorum | No acknowledgment; recover committed prefix only |
| DS12 | Crash after quorum but before reply | Reconcile command receipt; no duplicate mutation |

For every case report actual guest source/tree, backend binary digest, runtime/provider version, process count, fault schedule, expected versus actual trace, execution mode (native AOT, VM/JIT, interpreter), and exact source head. Start with Rust and Java as implementation candidates; this ordering is not an implementation claim. Require explicit NOT_IMPLEMENTED, NOT_EXECUTED or FAIL until a real multi-process guest/provider run passes. The fixed three-member abstract oracle assumes trusted durable quorum and atomic publication; it cannot prove crash recovery, network transport, Raft or linearizability of the implementation. No backend may claim a pass from oracle results alone.

### DS11–DS12 history-checker integration

The independent bounded history checker in [durable-state #16](https://github.com/atto-lang/atto-durable-objects.atto/pull/16) accepts histories with invocation order, response order (optional for lost replies), operation identity, payload and result. Real guest/provider traces must preserve these fields and distinguish pending/unknown from explicit rejection; do not synthesize a successful reply on timeout. A completed write preceding a read invocation must be visible to a linearizable read. Duplicate identical operations return the original receipt; a changed payload under the same ID must conflict. For each backend, record process IDs, crash location and durable state after reopening. Bounded oracle coverage is not a substitute for actual guest history checking. First integrate the same-host process-pair candidate in durable #9 and the stacked workflow replay #11, then extend the actual source graph runner #41. No Tier-1 backend is qualified by this documentation update.


### DS13–DS16: fixed-membership mergeable state

For an explicitly selected eventual-consistency profile, qualify a PN-counter with one authenticated writer per replica component, persistent monotonic component counters, and componentwise-max merge. Do not treat the counter as a linearizable balance, quota, lease, or consensus authority. Keep membership/configuration epoch separate from actor-owner fencing. No implicit CRDT mode for ordinary actor state.

| ID | Fault schedule | Expected result |
| --- | --- | --- |
| DS13 | Independent increments and decrements during partition, heal in every delivery order | Identical component vectors and value |
| DS14 | Duplicate/reordered state or delta delivery | No duplicated count; idempotent join |
| DS15 | Wrong incarnation, stale membership epoch, malformed vector or counter exhaustion | Reject without mutation |
| DS16 | Replica restart with persisted component high-water | No component reset or reused writer identity; reject incompatible snapshot |

Use the independent bounded PN-counter oracle in durable #16 as an abstract reference. A real guest/provider run must authenticate per-component writer provenance, verify schema and bounds before allocation, retain monotonic counters across restart, and report the exact backend binary/source and failure schedule. No membership change, Byzantine safety, network execution or financial invariant is established by the model. All nine backend cells per new case remain NOT_EXECUTED until actual guest receipts exist.

### DS17–DS19: persisted lease-clock and receipt admission

| ID | Fault schedule | Expected observation |
| --- | --- | --- |
| DS17 | Trusted host observes expiry, rejects a command, restarts, then supplies an earlier time | Persisted high-water rejects clock rollback; no state/receipt/outbox mutation |
| DS18 | Process A observes a pre-expiry time; process B advances the watermark past expiry; A resumes its business transaction | Recheck under the serialization point rejects A; no stale publication |
| DS19 | Stored outbox event bytes match but its operation ID differs from the durable command receipt | Fail closed; never return a successful duplicate receipt |

Use [durable #9](https://github.com/atto-lang/atto-durable-objects.atto/pull/9) as the same-host SQLite candidate and [durable #16](https://github.com/atto-lang/atto-durable-objects.atto/pull/16) as the abstract clock-admission reference. The host-supplied clock is trusted; the persisted watermark is deliberately committed even on business rejection. It is not a network clock synchronization or consensus mechanism. For each backend capture exact source, provider and binary identity, process/restart and observation ordering, final persisted state and explicit error classification. All new guest cells are NOT_EXECUTED until real execution is captured.

### DS20–DS22: durable mergeable components and retry identity

| ID | Fault schedule | Required observation |
| --- | --- | --- |
| DS20 | Crash after durable local component increment but before response; retry same stable writer-scoped operation ID | Original receipt; increment applied exactly once |
| DS21 | Crash before durable increment; retry, followed by duplicate and stale replica snapshots | At most one increment per ID; component high-water never decreases |
| DS22 | Restart both writers, heal partition and deliver final authenticated component snapshots in either order | Same component vector at both replicas; no acknowledged operation lost |

The bounded two-writer grow-only component reference in [durable #16](https://github.com/atto-lang/atto-durable-objects.atto/pull/16) is an abstract oracle, not a durable CRDT provider. A real test must prove atomic persistence of the writer component and immutable receipt, stable identity across reboot, rejection of changed payloads and exact backend/provider execution. Do not claim full PN-counter persistence, membership migration or network execution based on this submodel. All nine backend cells for each scenario are NOT_EXECUTED until real guest receipts exist.

#### DS20–DS22 executable host witness

[Durable state #16](https://github.com/atto-lang/atto-durable-objects.atto/pull/16) now includes `tests/persistent_crdt_sqlite_v1.cpp` (blob `d216b5ec184d7b7cd83ce820563c0a8e3731f970`), exact-file GCC 14.2 and Clang 17 ASan/UBSan passes against SQLite 3.46.1. Two real forked process exits exercise before/after commit, durable retry and restart. Two separate databases exercise stale/duplicate snapshot delivery and convergence, with explicit invalid identity/configuration/writer/bounds negatives. This is the host reference for guest DS20–DS22, not a source-language implementation. Each backend must execute its own compiled guest through the provider, capture actual process/transport identities and verify persisted component and receipt results; all 27 cells remain NOT_EXECUTED. Network partition and backup rollback protection are not established by this witness.

### DS23–DS25: persistent receipt integrity and concurrent retry

| ID | Scenario | Required outcome |
| --- | --- | --- |
| DS23 | Corrupt a historical post-operation pair while preserving aggregate delta counts | Reopen refuses the receipt chain; no forged duplicate response |
| DS24 | Four callers share two local connections and contend on 16 stable IDs | Exactly 16 durable operations, identical per-ID receipts, correct terminal pair after reopen |
| DS25 | Duplicate receipt rank, invalid stored key/class or mismatched terminal pair | Fail closed before admitting the writer, with explicit diagnostic |

[Durable #16](https://github.com/atto-lang/atto-durable-objects.atto/pull/16) now has a reusable bounded host reference and an exact-file GCC/Clang witness, 12/12 final-fixture runs, including 64 concurrent calls and 16 reopen retries per run. The separate bounded model checks 127 valid histories, 25,998 single-pair corruptions and other structural negatives; coherent rewrites can remain valid, so authentication/rollback protection is not established. All 27 new compiled guest cells remain NOT_EXECUTED until actual provider/guest receipts are available.


### DS26–DS42: authenticated persistent state and recovery (host reference integrated)

The cumulative host reference is now in [durable #16](https://github.com/atto-lang/atto-durable-objects.atto/pull/16), integration commit [7582c84](https://github.com/atto-lang/atto-durable-objects.atto/commit/7582c847af7358aebac76b39671dfcb34ca0c7e6). Its exact eleven integrated blobs were verified against the retained local candidate. The machine-readable schedules are in `tests/writer_epoch_parity_v1.json` (blob 5461443c1161c1ea054e2817fa85d368185fd6a7). They extend DS01–DS25 as follows:

| Fixtures | Host obligations |
| --- | --- |
| DS26–DS29 | authenticated rollback and divergent-prefix rejection, crash windows, missing anchor |
| DS30–DS33 | stale writer fencing, competing takeover, pending receipt recovery, epoch exhaustion |
| DS34–DS36 | signed supervisor permits, capability authentication, replay and retired capability rejection |
| DS37–DS39 | supervisor key generation rotation, crash reconciliation, concurrent authority changes |
| DS40–DS42 | two-distinct-signer emergency recovery, atomic dual fencing, reserved capacity |

All 153 additional guest cells are NOT_EXECUTED. The 42 × 9 = 378 registered combinations are obligations, not a parity result. Host source, native execution and symbolic protocol checks are distinct evidence classes. The trusted anchor is simulated using same-host SQLite; there is no production independent trust domain, authenticated network transport, Raft provider or deployed guest integration. The proposed recovery-quorum membership model in durable #16 is not a native recovery-key rotation implementation.


### DS43–DS45: recovery-quorum membership generation

| ID | Required executed guest/provider behavior |
| --- | --- |
| DS43 | Rotate one recovery slot using two distinct current signatures and replacement proof; reject duplicate approval, cross-role key and historical key reuse |
| DS44 | Crash before/after recovery membership commit; reject old-generation permit even when both signers remain active; preserve writer epoch and receipt prefix |
| DS45 | Reject new-generation permit signed with retired slot key; admit current quorum; verify persisted recovery-key history |

Native witness [durable #16](https://github.com/atto-lang/atto-durable-objects.atto/pull/16), commit b8e63d31f585ecdf07be46981ed4ce4ebe96fde1, header blob a7cfefb2920e88c27093e7f1ef64d9b6f744cd5b and fixture 84626a142a36af46ebf73b3e824b76553f2d4c22: 12/12 local GCC/Clang optimized and ASan/UBSan runs. Bounded generation model: 36,936 admissions, 24 stale-surviving-quorum mutant witnesses. The 27 additional guest cells remain NOT_EXECUTED. 45 scenarios × 9 backends = 405 registered obligations, not executed compiler parity.


### DS46–DS48: durable administrative reconciliation

| ID | Required executed guest/provider behavior |
| --- | --- |
| DS46 | Authority transition and administrative receipt commit atomically; a crash before commit leaves no successful receipt, and after commit preserves the original result |
| DS47 | Historical receipt remains immutable across later writer, supervisor and recovery generation changes; lookup confers no mutation authority and stale request remains fenced |
| DS48 | Altered signed request cannot identify the original receipt; wrong scope and anchor instance and impossible future metadata are rejected |

Native witness: [durable #16](https://github.com/atto-lang/atto-durable-objects.atto/pull/16), implementation commit a989c1797e6adf8d130aceae7875a4698a73f79c; 12/12 local GCC/Clang optimized and ASan/UBSan executions. The bounded model checks 305,880 admissions, 66,760 historical lookups and 66,760 replay cases. Takeover receipt process-exit coverage is still outstanding. All 27 new guest cells are NOT_EXECUTED; 48 scenarios × 9 backends = 432 registered obligations, not executed compiler parity. Query access is a trusted local administrative boundary, not production transport authentication.


### DS49–DS51: signed expiry, durable clock admission and takeover receipt crash boundaries

| ID | Required guest/provider behavior |
| --- | --- |
| DS49 | Signed administrative time bounds, inclusive start/exclusive expiry, tampered bounds and oversized window rejected |
| DS50 | Persist a valid observed clock advance despite rejected expired permit; after restart reject a backwards clock even for an otherwise authorized request |
| DS51 | Takeover crash before anchor commit preserves old epoch and no receipt; crash after commit preserves new epoch and exact historical receipt, including lookup after expiry |

Native witness: [durable #16](https://github.com/atto-lang/atto-durable-objects.atto/pull/16), implementation ac730af84c71c8f11f635f823c2600dc7312c490, exact header/fixture Git blobs verified; 12/12 GCC/Clang optimized and ASan/UBSan executions. Bounded clock model 3,750 admission schedules. These 27 additional guest cells are NOT_EXECUTED; 51 × 9 = 459 registered obligations. Trusted host wall time and durable independent anchor are assumptions; expiration is sampled at admission, not a hard commit deadline or active-writer lease.


### DS52–DS54: receipt HMAC key generation cutovers

| ID | Required guest/provider behavior |
| --- | --- |
| DS52 | Signed head-bound receipt key rotation; new receipts use new generation, old receipts remain verifiable; missing or incorrect key ring rejected |
| DS53 | Crash before/after key schedule commit; exact historical rotation receipt and original operation retry survive recovery |
| DS54 | Reject forged or stale-head rotation, prior-key reuse, consecutive empty generations and corrupted history; takeover using full key ring preserves state |

Native witness: [durable #16](https://github.com/atto-lang/atto-durable-objects.atto/pull/16), commit 71213af4aea49775abab70c7f43e61c5eeb52232; four local/remote file Git identities matched. 12/12 native GCC/Clang optimized and ASan/UBSan executions; symbolic key-schedule model 103,770 checks across 1,153 states. All 27 added guest cells remain NOT_EXECUTED; 54 scenarios × 9 backends = 486 registered obligations, not executed parity. Historical secrets remain required; secure destruction, external key custody and actual remote anchor are not provided.


### DS55–DS60: key-cutover races and emergency freeze

| ID | Required guest/provider behavior |
| --- | --- |
| DS55 | Concurrent write versus key cutover serializes: write-first invalidates signed head; rotation-first fences old ring |
| DS56 | Pending authenticated suffix prevents planned rotation until fully recovered and freshly authorized |
| DS57 | Independently generated old-key MAC at a new-generation rank, malformed schedule and oversized ring are rejected |
| DS58 | Two distinct current recovery signatures authorize a durable anchor-only freeze; duplicate/forged/stale recovery signatures rejected |
| DS59 | Crash before/after freeze commit exposes either no freeze or an immutable exact-request receipt and unchanged anchor rank/MAC |
| DS60 | After freeze, live/replacement writers and takeover cannot promote a pending suffix; emergency authority replacement cannot thaw |

DS55–57 native witness: durable #16 commit 987fc62f560ebb4363d7a3682618ba244a1527e1, five exact local Git blobs, prior 13 native runs including TSan and 208 cutover races. DS58–60 native witness: [durable #19](https://github.com/atto-lang/atto-durable-objects.atto/pull/19), commit 69e04ad3d03ea0bb23a6121a137c884686c223bb, four exact local Git blobs, final 12/12 native executions plus strict smoke; model 78 states and 196 edges, 3 counterexamples. Freeze is irreversible containment, not repair, key retirement or production recovery. All 54 additional guest cells remain NOT_EXECUTED; 60 scenarios × 9 backends = 540 registered obligations.
