#!/usr/bin/env node
// Runs the import matrix against real compilers and executes what they emit.
// usage: import-matrix.mjs --config compilers.json [--only name,...] [--jobs N] [--json out.json]
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, rm, symlink, realpath, readFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import cases from '../fixtures/import-matrix-v1/cases.mjs';

export function classify(c, result) {
  if (result.status === 'timeout' || result.status === 'crash') return result.status;
  if (c.expect === 'run') {
    if (result.status === 'ran') return result.value === '42' ? 'pass' : 'wrong-result';
    return 'unsupported';
  }
  if (result.artifact && result.status === 'rejected') return 'artifact-after-reject';
  return result.status === 'rejected' ? 'pass' : 'wrongly-accepted';
}

/** A rejection proves nothing unless the same form works in a valid program. */
export function settle(list, outcomes) {
  return new Map(list.map((c) => {
    const outcome = outcomes.get(c.id);
    if (c.control && outcome === 'pass' && outcomes.get(c.control) !== 'pass') return [c.id, 'inconclusive'];
    return [c.id, outcome];
  }));
}

export const BAD = new Set(['wrong-result', 'wrongly-accepted', 'artifact-after-reject', 'crash', 'timeout']);

function exec(command, { cwd, env, timeout }) {
  return new Promise((resolve) => {
    const child = spawn(command[0], command.slice(1), { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    let stdout = '', stderr = '', timedOut = false;
    const timer = setTimeout(() => { timedOut = true; try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ } }, timeout);
    child.stdout.on('data', (d) => { if (stdout.length < 1e6) stdout += d; });
    child.stderr.on('data', (d) => { if (stderr.length < 1e6) stderr += d; });
    child.on('error', (e) => { clearTimeout(timer); resolve({ code: 127, stdout, stderr: String(e) }); });
    child.on('close', (code, signal) => { clearTimeout(timer); resolve({ code, signal, timedOut, stdout, stderr }); });
  });
}

const PANIC = /panicked at|Segmentation fault|AddressSanitizer|Unhandled exception|StackOverflowError|NullPointerException|IndexOutOfBounds/;

async function runCase(compiler, c, timeout) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'atto-imports-')));
  const root = join(base, 'app'), outside = join(base, 'outside'), out = join(base, 'out');
  try {
    await mkdir(out, { recursive: true });
    const put = async (dir, files = {}) => {
      for (const [name, text] of Object.entries(files)) {
        const path = join(dir, name);
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, text.replaceAll('{OUTSIDE}', outside));
      }
    };
    await put(root, c.files);
    await put(outside, c.outside);
    for (const [folder, files] of Object.entries(c.siblings ?? {})) await put(join(base, folder), files);
    for (const [name, target] of Object.entries(c.symlinks ?? {})) {
      await mkdir(dirname(join(root, name)), { recursive: true });
      // Targets are written relative to the link's own folder.
      await symlink(target, join(root, name));
    }
    const vars = { ENTRY: join(root, c.entry), RELATIVE_ENTRY: c.entry, ROOT: root, OUT: out };
    const fill = (s) => s.replace(/\{([A-Z_]+)\}/g, (whole, k) => vars[k] ?? whole);
    let stdout = '';
    for (const [i, step] of compiler.steps.entries()) {
      const r = await exec(step.map(fill), { cwd: compiler.cwd ? fill(compiler.cwd) : root, env: { ...compiler.env, ...c.env }, timeout });
      const message = (r.stderr || r.stdout).trim().split('\n').slice(0, 3).join(' | ').replaceAll(base, '').slice(0, 300);
      if (r.timedOut) return { status: 'timeout', message };
      if (r.signal || r.code === 127 || PANIC.test(r.stderr)) return { status: 'crash', message };
      if (r.code !== 0) {
        // Only the first step is the compiler. A later failure is a bad artifact.
        if (i > 0 && !compiler.interpreted) return { status: 'crash', message: `step ${i + 1}: ${message}` };
        const artifact = compiler.artifact && await access(fill(compiler.artifact)).then(() => true, () => false);
        return { status: 'rejected', artifact, message };
      }
      stdout = r.stdout;
    }
    const value = stdout.trim().split('\n').at(-1)?.trim() ?? '';
    return { status: 'ran', value, message: value.slice(0, 120) };
  } finally {
    await rm(base, { recursive: true, force: true });
  }
}

export async function runMatrix(compilers, list, { jobs = 4, timeout = 60000 } = {}) {
  const queue = compilers.flatMap((compiler) => list.map((c) => ({ compiler, c })));
  const results = new Map(compilers.map((k) => [k.name, new Map()]));
  await Promise.all(Array.from({ length: jobs }, async () => {
    for (let job; (job = queue.shift());) {
      const r = await runCase(job.compiler, job.c, timeout);
      results.get(job.compiler.name).set(job.c.id, { ...r, outcome: classify(job.c, r) });
    }
  }));
  for (const found of results.values()) {
    const settled = settle(list, new Map([...found].map(([id, r]) => [id, r.outcome])));
    for (const [id, outcome] of settled) found.get(id).outcome = outcome;
  }
  return results;
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args[i + 1]; };
  const config = JSON.parse(await readFile(opt('--config') ?? 'compilers.json', 'utf8'));
  const only = opt('--only')?.split(',');
  const compilers = config.compilers.filter((k) => !only || only.includes(k.name));
  const list = cases.filter((c) => !opt('--case') || c.id.includes(opt('--case')));
  const results = await runMatrix(compilers, list, { jobs: Number(opt('--jobs') ?? 4) });
  const mark = { pass: 'ok', unsupported: '-', inconclusive: '?' };
  console.log(['case', ...compilers.map((k) => k.name)].join('\t'));
  for (const c of list) console.log([c.id, ...compilers.map((k) => { const o = results.get(k.name).get(c.id).outcome; return mark[o] ?? `**${o}**`; })].join('\t'));
  let bad = 0;
  for (const k of compilers) {
    for (const [id, r] of results.get(k.name)) if (BAD.has(r.outcome)) { bad++; console.log(`BAD ${k.name} ${id}: ${r.outcome}: ${r.message}`); }
  }
  if (opt('--json')) {
    await writeFile(opt('--json'), `${JSON.stringify(Object.fromEntries([...results].map(([k, v]) => [k, Object.fromEntries(v)])), null, 1)}\n`);
  }
  process.exitCode = bad ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(await realpath(process.argv[1])).href) await main();
