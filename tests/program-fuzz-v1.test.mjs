// Host-only checks for tools/program-fuzz-v1. The backend smoke tests run
// only when a compiler is available locally; they are skipped otherwise and
// are never parity evidence.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { availableBackends } from '../tools/program-fuzz-v1/backends.mjs';
import { classify, diagKey, makeCase } from '../tools/program-fuzz-v1/fuzz.mjs';
import { Choices, generate } from '../tools/program-fuzz-v1/gen.mjs';
import { I64_MAX, evaluate, printExpr, printProgram } from '../tools/program-fuzz-v1/lang.mjs';
import { SplitMix64, caseSeed } from '../tools/program-fuzz-v1/prng.mjs';
import { shrinkChoices } from '../tools/program-fuzz-v1/shrink.mjs';

const lit = v => ({ k: 'lit', v: BigInt(v) });
const bin = (op, a, b) => ({ k: 'bin', op, a, b });
const mainReturning = e => ({ fns: [{ name: 'main', params: [], ret: 'int', body: [], result: e }] });

test('SplitMix64 matches the published vector for seed 1234567', () => {
  const r = new SplitMix64(1234567n);
  assert.deepEqual([r.next(), r.next(), r.next(), r.next(), r.next()], [
    6457827717110365317n, 3203168211198807973n, 9817491932198370423n,
    4593380528125082431n, 16408922859458223821n,
  ]);
});

test('a case seed replays to the same program, independent of other cases', () => {
  const a = makeCase(new Choices({ seed: caseSeed(7n, 3) }), 'arith').source;
  const b = makeCase(new Choices({ seed: caseSeed(7n, 3) }), 'arith').source;
  const c = makeCase(new Choices({ seed: caseSeed(7n, 4) }), 'arith').source;
  assert.equal(a, b);
  assert.notEqual(a, c);
});

test('a recorded choice sequence replays to the identical program', () => {
  for (let i = 0; i < 50; i++) {
    const ch = new Choices({ seed: caseSeed(11n, i) });
    const src = printProgram(generate(ch));
    assert.equal(printProgram(generate(new Choices({ replay: ch.record }))), src);
  }
});

test('the empty choice sequence is the simplest program', () => {
  assert.equal(printProgram(generate(new Choices({ replay: [] }))), 'pub fnc main(): int {\n  return 0;\n}\n');
});

test('arbitrary choice sequences still generate bounded, evaluable programs', () => {
  const r = new SplitMix64(99n);
  for (let i = 0; i < 300; i++) {
    const len = Number(r.below(400n));
    const seq = Array.from({ length: len }, () => Number(r.below(1n << 32n)));
    const out = evaluate(generate(new Choices({ replay: seq })));
    assert.ok(out.kind === 'value' || out.kind === 'trap', out.kind);
  }
});

test('the oracle traps on checked i64 overflow and nowhere else', () => {
  assert.equal(evaluate(mainReturning(bin('+', lit(I64_MAX), lit(1)))).kind, 'trap');
  assert.deepEqual(evaluate(mainReturning(bin('-', lit(0), bin('+', lit(I64_MAX), lit(0))))), { kind: 'value', value: -I64_MAX });
  assert.deepEqual(evaluate(mainReturning(bin('*', lit(3037000499n), lit(3037000499n)))), { kind: 'value', value: 9223372030926249001n });
  assert.equal(evaluate(mainReturning(bin('*', lit(3037000500n), lit(3037000500n)))).kind, 'trap');
  // -(MAX) - 1 is MIN; negating MIN overflows.
  const min = bin('-', { k: 'neg', e: lit(I64_MAX) }, lit(1));
  assert.deepEqual(evaluate(mainReturning(min)), { kind: 'value', value: -(1n << 63n) });
  assert.equal(evaluate(mainReturning({ k: 'neg', e: min })).kind, 'trap');
});

test('a ternary evaluates only the chosen arm', () => {
  const overflow = bin('+', lit(I64_MAX), lit(1));
  const e = { k: 'tern', c: { k: 'bool', v: true }, a: lit(42), b: overflow };
  assert.deepEqual(evaluate(mainReturning(e)), { kind: 'value', value: 42n });
});

test('arith parens keep + - * meaning and wrap everything else', () => {
  assert.equal(printExpr(bin('-', lit(1), bin('-', lit(2), lit(3)))), '1 - (2 - 3)');
  assert.equal(printExpr(bin('-', bin('-', lit(1), lit(2)), lit(3))), '1 - 2 - 3');
  assert.equal(printExpr(bin('*', bin('+', lit(1), lit(2)), lit(3))), '(1 + 2) * 3');
  assert.equal(printExpr(bin('+', lit(1), bin('*', lit(2), lit(3)))), '1 + 2 * 3');
  assert.equal(printExpr(bin('+', lit(1), { k: 'neg', e: lit(2) })), '1 + (-2)');
  assert.equal(printExpr(bin('+', lit(1), lit(2)), { parens: 'full' }), '1 + 2');
  assert.equal(printExpr(bin('+', bin('+', lit(1), lit(2)), lit(3)), { parens: 'full' }), '(1 + 2) + 3');
});

test('--avoid shapes are honored', () => {
  for (let i = 0; i < 300; i++) {
    const p = generate(new Choices({ seed: caseSeed(5n, i) }), { avoid: ['cond-ternary', 'else-leading-if'] });
    const walk = (n, inCond) => {
      if (!n || typeof n !== 'object') return;
      if (Array.isArray(n)) return n.forEach(x => walk(x, inCond));
      if (inCond) assert.notEqual(n.k, 'tern');
      if (n.k === 'if') {
        walk(n.c, true);
        if (n.else) assert.notEqual(n.else[0].k, 'if');
        walk(n.then, false);
        walk(n.else, false);
        return;
      }
      for (const v of Object.values(n)) walk(v, inCond);
    };
    walk(p.fns, false);
  }
  assert.throws(() => generate(new Choices({ replay: [] }), { avoid: ['nope'] }), /unknown --avoid/);
});

test('the shrinker reaches the minimal program for a synthetic property', () => {
  // "Interesting": main's result contains a multiplication. Minimal: 0 * 0.
  const hasMul = e => e && typeof e === 'object' && (e.op === '*' || Object.values(e).some(hasMul));
  let shrunk = 0;
  for (let i = 0; shrunk < 10; i++) {
    const ch = new Choices({ seed: caseSeed(3n, i) });
    const p = generate(ch);
    if (!hasMul(p.fns.at(-1).result) || ch.record.length < 50) continue;
    // Like the fuzzer: only a source not seen before costs a backend run.
    const seen = new Set();
    const res = shrinkChoices(ch.record, cand => {
      const c = new Choices({ replay: cand });
      const q = generate(c);
      const src = printProgram(q);
      const executed = !seen.has(src);
      seen.add(src);
      return { record: hasMul(q.fns.at(-1).result) ? c.record : null, spans: c.spans, executed };
    }, { spans: ch.spans, budget: 1000 });
    assert.equal(printProgram(generate(new Choices({ replay: res.choices }))), 'pub fnc main(): int {\n  return 0 * 0;\n}\n', `case ${i}`);
    shrunk++;
  }
});

test('classification and diagnostic keys', () => {
  const v = x => ({ kind: 'value', value: BigInt(x) });
  assert.equal(classify(v(1), v(1)), 'agree');
  assert.equal(classify(v(1), v(2)), 'wrong_value');
  assert.equal(classify({ kind: 'trap' }, v(2)), 'trap->value');
  assert.equal(classify(v(1), { kind: 'trap' }), 'value->trap');
  assert.equal(classify(v(1), { kind: 'infra_error' }), 'infra');
  assert.equal(diagKey("/tmp/x/case.atto:4:13: E_SYNTAX: expected ')', found '?'"), "E_SYNTAX: expected ')', found '?'");
  assert.equal(diagKey("oreslang-llvmc: expected 'fi' at byte 54 [file: /tmp/a.atto]"), "expected 'fi' at byte N");
  assert.equal(diagKey("x: E_IMMUTABLE: cannot reassign val binding 'v3'"), "E_IMMUTABLE: cannot reassign val binding 'ID'");
});

// Adapter smoke tests: the harness must see a wrong value and a trap, or a
// clean run means nothing.
for (const b of availableBackends()) {
  test(`${b.name} adapter observes full i64 values and traps`, () => {
    const dir = mkdtempSync(join(tmpdir(), 'atto-fuzz-test-'));
    try {
      const obs = src => {
        const f = join(dir, 'case.atto');
        writeFileSync(f, src);
        return b.observe(f, dir);
      };
      assert.deepEqual(obs('pub fnc main(): int {\n  return 9223372036854775807 - 1;\n}\n'), { kind: 'value', value: I64_MAX - 1n });
      assert.deepEqual(obs('pub fnc main(): int {\n  return 0 - 4294967296 * 3;\n}\n'), { kind: 'value', value: -12884901888n });
      assert.equal(obs('pub fnc main(): int {\n  return 9223372036854775807 + 1;\n}\n').kind, 'trap');
      assert.equal(obs('pub fnc main(): int {\n  return nope;\n}\n').kind, 'compile_reject');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}
