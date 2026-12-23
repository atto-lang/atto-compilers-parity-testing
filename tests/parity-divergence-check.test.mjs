import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findDivergences } from "../tools/parity-divergence-check.mjs";

const rec = (case_id, backend, status, suite = "legacy") => ({
  suite,
  case_id,
  backend,
  status,
});

test("agreeing verified backends are not divergence", () => {
  const report = { schema_version: 2, records: [rec("01", "llvm", "pass"), rec("01", "java", "pass")] };
  assert.deepEqual(findDivergences(report), []);
});

test("pass vs expected_reject on the same case is divergence", () => {
  const report = { schema_version: 2, records: [rec("01", "llvm", "pass"), rec("01", "java", "expected_reject")] };
  assert.equal(findDivergences(report).length, 1);
});

test("non-verified statuses never count as divergence", () => {
  const report = {
    schema_version: 2,
    records: [rec("01", "llvm", "pass"), rec("01", "java", "backend_not_configured"), rec("01", "wasm", "not_run")],
  };
  assert.deepEqual(findDivergences(report), []);
});

test("different suites with the same case_id do not collide", () => {
  const report = {
    schema_version: 2,
    records: [rec("01", "llvm", "pass", "legacy"), rec("01", "java", "expected_reject", "actor")],
  };
  assert.deepEqual(findDivergences(report), []);
});

test("CLI exits 1 on divergence and 0 on agreement", () => {
  const dir = mkdtempSync(join(tmpdir(), "parity-div-"));
  const bad = join(dir, "bad.json");
  writeFileSync(bad, JSON.stringify({ schema_version: 2, records: [rec("01", "llvm", "pass"), rec("01", "java", "expected_reject")] }));
  const good = join(dir, "good.json");
  writeFileSync(good, JSON.stringify({ schema_version: 2, records: [rec("01", "llvm", "pass"), rec("01", "java", "pass")] }));
  assert.equal(spawnSync("node", ["tools/parity-divergence-check.mjs", bad], { encoding: "utf8" }).status, 1);
  assert.equal(spawnSync("node", ["tools/parity-divergence-check.mjs", good], { encoding: "utf8" }).status, 0);
});
