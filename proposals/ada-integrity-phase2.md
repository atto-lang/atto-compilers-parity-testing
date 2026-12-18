# High-integrity conformance matrix

Non-normative proposal. Tracks #148. Depends on atto-lang/atto-spec#859 and atto-lang/atto-formal-verification#115.

Each case requires source fixture, expected diagnostic or observable result, exact compiler SHA and target. Status starts NOT_EXECUTED; unsupported is not pass. No invented guest syntax.

## Acceptance matrix

| Case | Status |
|---|---|
| bounded-literal-reject | NOT_EXECUTED |
| bounded-runtime-reject | NOT_EXECUTED |
| bounded-endpoints-accept | NOT_EXECUTED |
| nominal-mismatch-reject | NOT_EXECUTED |
| fixed-point-tie | NOT_EXECUTED |
| modular-wrap | NOT_EXECUTED |
| layout-overlap-reject | NOT_EXECUTED |
| contract-pre-failure | NOT_EXECUTED |
| contract-post-failure | NOT_EXECUTED |
| proof-unknown-retains-check | NOT_EXECUTED |
| init-missing-reject | NOT_EXECUTED |
| profile-unbounded-mailbox-reject | NOT_EXECUTED |

Reference: https://ada-rapporteur-group.github.io/ARM/Ada_2022/RM-D-13.html
