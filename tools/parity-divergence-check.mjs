#!/usr/bin/env node
// Divergence gate for parity-runner reports (schema_version 2).
//
// A case diverges when two backends both produced a *verified* execution
// status for the same (suite, case_id) but disagree: one `pass` and one
// `expected_reject`. Non-verified statuses (not_run, backend_not_configured,
// unvalidated, compile_infrastructure_failure, ...) are NOT divergence:
// they are absence of evidence, and the runner's own --execute hard-fail
// already rejects them. This check only fails on contradictory verified
// evidence, so a report with zero verified records passes here but is
// reported as NOT_EXECUTED by the caller.
import { readFileSync } from "node:fs";

const VERIFIED = new Set(["pass", "expected_reject"]);

export function findDivergences(report) {
  const byCase = new Map();
  for (const record of report.records ?? []) {
    if (!VERIFIED.has(record.status)) continue;
    const key = `${record.suite ?? ""}/${record.case_id}`;
    if (!byCase.has(key)) byCase.set(key, new Map());
    byCase.get(key).set(record.backend, record.status);
  }
  const divergences = [];
  for (const [key, byBackend] of byCase) {
    const statuses = new Set(byBackend.values());
    if (statuses.size > 1) {
      divergences.push({
        case: key,
        byBackend: Object.fromEntries(byBackend),
      });
    }
  }
  return divergences;
}

function main() {
  const path = process.argv[2];
  if (!path) {
    console.error("usage: parity-divergence-check.mjs <parity-results.json>");
    process.exit(2);
  }
  const report = JSON.parse(readFileSync(path, "utf8"));
  if (report.schema_version !== 2) {
    console.error(`unsupported schema_version: ${report.schema_version}`);
    process.exit(2);
  }
  const divergences = findDivergences(report);
  const verified = (report.records ?? []).filter((r) => VERIFIED.has(r.status)).length;
  console.log(
    `PARITY_DIVERGENCE_CHECK records=${report.records?.length ?? 0} verified=${verified} divergences=${divergences.length}`,
  );
  if (divergences.length > 0) {
    for (const d of divergences) console.error(`DIVERGENCE ${d.case}: ${JSON.stringify(d.byBackend)}`);
    process.exit(1);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main();
