#!/usr/bin/env node
// Differential program fuzzer for AttoLang backends.
//
//   node tools/program-fuzz-v1/fuzz.mjs [--seed N] [--count N] [--backends rs,llvm]
//        [--shrink-budget N] [--out DIR] [--parens arith|full] [--avoid SHAPE,...]
//   node tools/program-fuzz-v1/fuzz.mjs --show SEED:INDEX     print one program and its oracle
//   node tools/program-fuzz-v1/fuzz.mjs --replay receipt.json re-run a finding
//
// Each case is generated from caseSeed(seed, index), evaluated by the
// reference evaluator, then compiled and run on every selected backend.
// A disagreement is shrunk over its choice sequence and written to
// DIR/<signature-hash>/ with the shrunk source and a JSON receipt.
//
// Evidence class: exploratory. A run where every backend agrees is not a
// parity pass for any fixture, and no finding is a verified compiler bug
// until someone has triaged it against the spec.

import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { availableBackends } from './backends.mjs';
import { Choices, GENERATOR_VERSION, generate } from './gen.mjs';
import { evaluate, printProgram } from './lang.mjs';
import { caseSeed } from './prng.mjs';
import { shrinkChoices } from './shrink.mjs';

function parseArgs(argv) {
  const a = { count: 100, shrinkBudget: 600, out: 'fuzz-findings', parens: 'arith', gen: {} };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const v = () => argv[++i];
    if (k === '--seed') a.seed = BigInt(v());
    else if (k === '--count') a.count = Number(v());
    else if (k === '--backends') a.backends = v().split(',').filter(Boolean);
    else if (k === '--shrink-budget') a.shrinkBudget = Number(v());
    else if (k === '--out') a.out = v();
    else if (k === '--parens') a.parens = v();
    else if (k === '--show') a.show = v();
    else if (k === '--replay') a.replay = v();
    else if (k === '--quiet') a.quiet = true;
    else if (k === '--avoid') a.gen.avoid = v().split(',').filter(Boolean);
    else throw new Error(`unknown argument ${k}`);
  }
  if (!['arith', 'full'].includes(a.parens)) throw new Error('--parens is arith or full');
  return a;
}

// Diagnostics are reduced to their reason, so shrinking a rejection keeps
// the same reason instead of drifting to a different rejection.
export function diagKey(detail) {
  const s = String(detail || '');
  const code = s.match(/\bE_[A-Z_]+\b/);
  const msg = code ? s.slice(code.index) : s.replace(/^[^:]*:\s*/, '');
  return msg
    .replace(/\[file:[^\]]*\]/g, '')
    .replace(/at byte \d+/g, 'at byte N')
    .replace(/'(?:v|p|f)\d+'|'fuel'/g, "'ID'")
    .replace(/\d+/g, 'N')
    .trim()
    .slice(0, 120);
}

export function classify(oracle, obs) {
  if (obs.kind === 'infra_error') return 'infra';
  if (obs.kind === 'compile_reject') return `reject[${diagKey(obs.detail)}]`;
  if (obs.kind !== oracle.kind) return `${oracle.kind}->${obs.kind}`;
  if (obs.kind === 'value' && obs.value !== oracle.value) return 'wrong_value';
  return 'agree';
}

function signatureOf(classes) {
  return Object.entries(classes)
    .filter(([, c]) => c !== 'agree' && c !== 'infra')
    .map(([b, c]) => `${b}:${c}`)
    .sort()
    .join(' ');
}

function showOutcome(o) {
  if (o.kind === 'value') return `value ${o.value}`;
  return o.detail ? `${o.kind} (${o.detail})` : o.reason ? `${o.kind} (${o.reason})` : o.kind;
}

function jsonable(o) {
  return JSON.parse(JSON.stringify(o, (_, v) => (typeof v === 'bigint' ? v.toString() : v)));
}

export function makeCase(choices, parens, gen = {}) {
  const program = generate(choices, gen);
  const source = printProgram(program, { parens });
  const oracle = evaluate(program);
  return { program, source, oracle, record: choices.record, spans: choices.spans };
}

function observeAll(backends, source) {
  const dir = mkdtempSync(join(tmpdir(), 'atto-fuzz-'));
  try {
    const srcPath = join(dir, 'case.atto');
    writeFileSync(srcPath, source);
    const obs = {};
    for (const b of backends) obs[b.name] = b.observe(srcPath, dir);
    return obs;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function runCase(backends, choices, parens, gen = {}) {
  const c = makeCase(choices, parens, gen);
  if (c.oracle.kind === 'unbounded') return { ...c, skipped: true };
  const obs = observeAll(backends, c.source);
  const classes = Object.fromEntries(Object.entries(obs).map(([b, o]) => [b, classify(c.oracle, o)]));
  return { ...c, obs, classes, signature: signatureOf(classes) };
}

function writeFinding(outDir, meta, original, shrunk, shrinkStats, backends) {
  const id = createHash('sha256').update(shrunk.signature).digest('hex').slice(0, 12);
  const dir = join(outDir, id);
  mkdirSync(dir, { recursive: true });
  const header = [
    `${GENERATOR_VERSION} finding ${id}: ${shrunk.signature}`,
    `oracle: ${showOutcome(shrunk.oracle)}`,
    ...Object.entries(shrunk.obs).map(([b, o]) => `${b}: ${showOutcome(o)}`),
  ];
  writeFileSync(join(dir, 'shrunk.atto'), printProgram(shrunk.program, { parens: meta.parens, header }));
  writeFileSync(join(dir, 'original.atto'), original.source);
  const receipt = {
    schema: 'atto.program-fuzz.finding.v1',
    evidence_class: 'exploratory_differential_not_parity_evidence',
    generator: GENERATOR_VERSION,
    signature: shrunk.signature,
    run_seed: meta.seed.toString(),
    case_index: meta.index,
    case_seed: meta.caseSeed.toString(),
    parens: meta.parens,
    gen: meta.gen,
    backends: backends.map(b => ({ name: b.name, tool: b.tool, tool_sha256: b.toolSha256 })),
    oracle: jsonable(shrunk.oracle),
    observations: jsonable(shrunk.obs),
    original: { choices: original.record.length, source_lines: original.source.split('\n').length - 1, observations: jsonable(original.obs) },
    shrink: { ...shrinkStats, choices_after: shrunk.record.length },
    choices: shrunk.record,
  };
  writeFileSync(join(dir, 'receipt.json'), JSON.stringify(receipt, null, 2) + '\n');
  return { id, dir };
}

function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.show) {
    const [s, i] = args.show.split(':');
    const c = makeCase(new Choices({ seed: caseSeed(BigInt(s), Number(i ?? 0)) }), args.parens, args.gen);
    process.stdout.write(c.source);
    console.error(`oracle: ${showOutcome(c.oracle)}`);
    return;
  }

  const backends = availableBackends(args.backends);
  if (!backends.length) throw new Error('no backend available: set ATTOC and/or ATTO_LLVMC');

  if (args.replay) {
    const r = JSON.parse(readFileSync(args.replay, 'utf8'));
    // Another version would decode the choices to a different program.
    if (r.generator !== GENERATOR_VERSION) throw new Error(`receipt is from generator ${r.generator}, this is ${GENERATOR_VERSION}: compile its shrunk.atto directly instead`);
    const c = runCase(backends, new Choices({ replay: r.choices }), r.parens || args.parens, r.gen || args.gen);
    process.stdout.write(c.source);
    console.log(`oracle: ${showOutcome(c.oracle)}`);
    for (const [b, o] of Object.entries(c.obs)) console.log(`${b}: ${showOutcome(o)} [${c.classes[b]}]`);
    console.log(c.signature === r.signature ? 'reproduced' : `NOT reproduced (now: ${c.signature || 'all agree'})`);
    process.exitCode = c.signature === r.signature ? 0 : 1;
    return;
  }

  const seed = args.seed ?? BigInt('0x' + randomBytes(8).toString('hex'));
  const outDir = resolve(args.out);
  console.log(`${GENERATOR_VERSION} seed=${seed} count=${args.count} backends=${backends.map(b => b.name).join(',')}`);

  const tally = { oracle: { value: 0, trap: 0, skipped: 0 }, perBackend: {} };
  for (const b of backends) tally.perBackend[b.name] = {};
  const findings = new Map();

  for (let i = 0; i < args.count; i++) {
    const cs = caseSeed(seed, i);
    const c = runCase(backends, new Choices({ seed: cs }), args.parens, args.gen);
    if (c.skipped) {
      tally.oracle.skipped++;
      continue;
    }
    tally.oracle[c.oracle.kind]++;
    for (const [b, cls] of Object.entries(c.classes)) {
      tally.perBackend[b][cls] = (tally.perBackend[b][cls] || 0) + 1;
    }
    if (!c.signature) continue;
    if (findings.has(c.signature)) {
      findings.get(c.signature).hits++;
      continue;
    }

    // Shrink against only the backends involved in this signature, and run
    // each distinct regenerated source at most once.
    const involved = backends.filter(b => c.signature.includes(`${b.name}:`));
    const seen = new Map();
    const stats = shrinkChoices(c.record, cand => {
      const k = makeCase(new Choices({ replay: cand }), args.parens, args.gen);
      if (k.oracle.kind === 'unbounded') return { record: null, executed: false };
      if (seen.has(k.source)) return { record: seen.get(k.source) ? k.record : null, spans: k.spans, executed: false };
      const r = runCase(involved, new Choices({ replay: cand }), args.parens, args.gen);
      const ok = r.signature === c.signature;
      seen.set(k.source, ok);
      return { record: ok ? r.record : null, spans: r.spans, executed: true };
    }, { spans: c.spans, budget: args.shrinkBudget });
    const shrunk = runCase(backends, new Choices({ replay: stats.choices }), args.parens, args.gen);
    const where = writeFinding(outDir, { seed, index: i, caseSeed: cs, parens: args.parens, gen: args.gen }, c, shrunk, stats, backends);
    findings.set(c.signature, { hits: 1, ...where, lines: shrunk.source.split('\n').length - 1, originalLines: c.source.split('\n').length - 1 });
    console.log(`case ${i}: NEW ${c.signature}\n  shrunk ${c.source.split('\n').length - 1} -> ${shrunk.source.split('\n').length - 1} lines with ${stats.executed} backend runs: ${where.dir}`);
    if (!args.quiet) process.stdout.write(shrunk.source.trimEnd().replace(/^/gm, '    ') + '\n');
  }

  console.log('\noracle outcomes:', tally.oracle);
  for (const [b, t] of Object.entries(tally.perBackend)) console.log(`${b}:`, t);
  console.log(`distinct findings: ${findings.size}`);
  for (const [sig, f] of findings) console.log(`  ${f.id}  x${f.hits}  ${sig}`);

  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, `summary-${seed}.json`), JSON.stringify({
    schema: 'atto.program-fuzz.summary.v1',
    evidence_class: 'exploratory_differential_not_parity_evidence',
    generator: GENERATOR_VERSION,
    seed: seed.toString(),
    count: args.count,
    parens: args.parens,
    gen: args.gen,
    backends: backends.map(b => ({ name: b.name, tool: b.tool, tool_sha256: b.toolSha256 })),
    tally,
    findings: [...findings].map(([signature, f]) => ({ signature, id: f.id, hits: f.hits })),
  }, null, 2) + '\n');
}

if (process.argv[1] && resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
  try {
    main();
  } catch (err) {
    console.error(`program-fuzz: ${err.message}`);
    process.exitCode = 2;
  }
}
