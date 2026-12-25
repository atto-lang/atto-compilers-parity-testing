// Backend adapters. Each compiles one source file and runs it, returning an
// observation:
//   { kind: 'value', value: BigInt }    main returned normally
//   { kind: 'trap', detail }            guest trapped (checked overflow, etc.)
//   { kind: 'compile_reject', detail }  compiler refused the program
//   { kind: 'infra_error', detail }     the host side failed; never a pass
//
// main's full i64 result is read on every backend, not the 8-bit process
// exit status, so a wrong high bit is still a mismatch.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const HERE = new URL('.', import.meta.url).pathname;
const ROOT = resolve(HERE, '../../..');
const TIMEOUT_MS = 20_000;

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { timeout: TIMEOUT_MS, maxBuffer: 64 << 20, ...opts });
  return {
    status: r.status,
    signal: r.signal,
    error: r.error ? String(r.error.message || r.error) : null,
    stdout: r.stdout ? r.stdout.toString() : '',
    stderr: r.stderr ? r.stderr.toString() : '',
  };
}

function firstLine(s) {
  return (s || '').trim().split('\n')[0].slice(0, 300);
}

export function sha256File(path) {
  try {
    return createHash('sha256').update(readFileSync(path)).digest('hex');
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- rs (wasm)
// atto-source.rs `attoc` emits an atto.browser.guest.v2 module: main is
// () -> i64, and `panic_code` is nonzero after a checked trap.

function rsBackend() {
  const attoc = process.env.ATTOC ||
    [join(ROOT, 'atto-source.rs/target/release/attoc'), join(ROOT, 'atto-source.rs/target/debug/attoc')].find(existsSync);
  if (!attoc || !existsSync(attoc)) return null;
  return {
    name: 'rs',
    tool: attoc,
    toolSha256: sha256File(attoc),
    observe(srcPath, dir) {
      const wasmPath = join(dir, 'rs.wasm');
      const c = run(attoc, [srcPath, '-o', wasmPath]);
      if (c.error || c.signal) return { kind: 'infra_error', detail: `attoc: ${c.error || c.signal}` };
      if (c.status === 1) return { kind: 'compile_reject', detail: firstLine(c.stderr) };
      if (c.status !== 0) return { kind: 'infra_error', detail: `attoc exit ${c.status}: ${firstLine(c.stderr)}` };
      let instance;
      try {
        const module = new WebAssembly.Module(readFileSync(wasmPath));
        const noop = () => {};
        const imports = { atto: { print_i64: noop, print_bool: noop, print_str: noop, print_newline: noop } };
        instance = new WebAssembly.Instance(module, imports);
      } catch (err) {
        return { kind: 'infra_error', detail: `instantiate: ${err.message}` };
      }
      const panic = () => {
        const g = instance.exports.panic_code;
        return g instanceof WebAssembly.Global ? Number(g.value) : 0;
      };
      try {
        const v = instance.exports.main();
        if (panic() !== 0) return { kind: 'trap', detail: `panic_code ${panic()}` };
        return { kind: 'value', value: BigInt(v) };
      } catch (err) {
        return { kind: 'trap', detail: `panic_code ${panic()}: ${err.message}` };
      }
    },
  };
}

// --------------------------------------------------------------- llvm (IR)
// oreslang-llvmc prints textual IR whose @main clamps the result to an exit
// status. The adapter renames that @main and links a C driver that prints
// the full i64 from @__oreslang_guest_main. Overflow lowers to llvm.trap,
// which arrives here as SIGTRAP or SIGILL.

const DRIVER = `#include <stdio.h>
extern long long __oreslang_guest_main(void);
int main(void) { printf("%lld\\n", __oreslang_guest_main()); return 0; }
`;

function llvmBackend() {
  const llvmc = process.env.ATTO_LLVMC || join(ROOT, 'atto-source.llvm/build/oreslang-llvmc');
  const clang = process.env.CLANG || 'clang';
  if (!existsSync(llvmc)) return null;
  return {
    name: 'llvm',
    tool: llvmc,
    toolSha256: sha256File(llvmc),
    observe(srcPath, dir) {
      const c = run(llvmc, [srcPath]);
      if (c.error || c.signal) return { kind: 'infra_error', detail: `llvmc: ${c.error || c.signal}` };
      if (c.status !== 0) return { kind: 'compile_reject', detail: firstLine(c.stderr) };
      const ir = c.stdout.replace(/^define i32 @main\(\)/m, 'define i32 @__atto_ir_main()');
      if (!ir.includes('@__oreslang_guest_main')) return { kind: 'infra_error', detail: 'IR has no @__oreslang_guest_main' };
      const llPath = join(dir, 'llvm.ll');
      const drvPath = join(dir, 'driver.c');
      const exePath = join(dir, 'llvm.exe');
      writeFileSync(llPath, ir);
      writeFileSync(drvPath, DRIVER);
      const l = run(clang, ['-w', '-O0', llPath, drvPath, '-o', exePath]);
      if (l.status !== 0) return { kind: 'infra_error', detail: `clang: ${firstLine(l.stderr) || l.error}` };
      const x = run(exePath, []);
      if (x.signal === 'SIGTRAP' || x.signal === 'SIGILL') return { kind: 'trap', detail: x.signal };
      if (x.error || x.signal || x.status !== 0) {
        return { kind: 'infra_error', detail: `run: ${x.error || x.signal || `exit ${x.status}`}` };
      }
      const out = x.stdout.trim();
      if (!/^-?\d+$/.test(out)) return { kind: 'infra_error', detail: `unexpected stdout ${JSON.stringify(out.slice(0, 80))}` };
      return { kind: 'value', value: BigInt(out) };
    },
  };
}

export function availableBackends(names) {
  const all = [rsBackend(), llvmBackend()].filter(Boolean);
  if (!names) return all;
  const want = new Set(names);
  const chosen = all.filter(b => want.has(b.name));
  for (const n of want) {
    if (!chosen.some(b => b.name === n)) throw new Error(`backend ${n} is not available on this host`);
  }
  return chosen;
}
