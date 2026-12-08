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

## Persisted election vote crash obligations (VOTE01–VOTE05)

Integrate these cases into the existing same-source harness (#41), using the independent [persisted vote crash model](https://github.com/atto-lang/atto-formal-verification/pull/13) as a bounded reference only. Do not assign DS numbers that may collide with other distributed-state work.

| ID | Fault schedule | Required observation |
| --- | --- | --- |
| VOTE01 | Crash before durable vote persistence, before any reply | No affirmative reply; a later eligible vote may be persisted |
| VOTE02 | Crash after durable vote persistence but before reply | Restart retains the vote; same-term different-candidate vote denied |
| VOTE03 | Crash after affirmative reply, then restart | Same-term different-candidate vote denied; original recipient may retain its response |
| VOTE04 | Retry or duplicate delivery of an affirmative vote | A voter contributes at most one distinct vote to a certificate |
| VOTE05 | Faulty provider replies before persistence, crashes, then votes for another candidate | Harness detects two distinct competing majority certificates as a negative control |

Each test must capture authenticated voter identity, configured membership, term, candidate, durable persistence boundary, response delivery and restart events. Do not mistake a process restart with the same in-memory object for durable recovery. VOTE05 uses an intentionally broken test provider only; the production provider must not expose a bypass.

Apply the five obligations to Rust, Java, LLVM, Cranelift, Forge, .NET, Wasm, JS and Wasmtime (45 planned combinations). All are NOT_EXECUTED until real provider-backed execution with exact source and binary receipts. If the backend cannot host the required provider, report NOT_IMPLEMENTED or UNSUPPORTED explicitly. The abstract one-term, three-voter model is not a multi-term Raft or disk/network proof.

## Multi-term log safety obligations (LOG01–LOG05)

Companion independent finite reference: [atto-formal-verification #14](https://github.com/atto-lang/atto-formal-verification/pull/14). Its executed bounded model covers three voters, five terms and two entries per log, and detects all three defective guard variants. Provider tests must exercise independent replica processes and record durable logs rather than infer production behavior from the model.

| ID | Injected condition | Required observation |
| --- | --- | --- |
| LOG01 | Candidate log behind a majority's last-log term/index | No election certificate for that candidate |
| LOG02 | Append with matching index but wrong previous term | Reject without altering follower log |
| LOG03 | New leader reconciles conflicting uncommitted suffix | Preserve committed prefix; truncate only conflicting uncommitted suffix |
| LOG04 | Old-term entry reaches a majority after leadership changes | Do not advance commit solely from that replication count; require the current-term commit rule |
| LOG05 | Deliberately broken test provider removes freshness, previous-term, or current-term guard | Detect each corresponding safety violation; never expose the defect switch in production |

Apply all five obligations across the nine compiler targets as provider-backed qualification cases (45 additional planned cells, 90 combined with VOTE01–VOTE05). Capture term, configuration, leader, log indexes, entry identity, durable append events, commit indexes and fault schedule. Status remains NOT_EXECUTED until real guest/provider receipts exist. The abstract oracle assumes serialized elections, unique leader per term and immediate replication; it is not a network, disk, dynamic-membership or unbounded Raft proof.
