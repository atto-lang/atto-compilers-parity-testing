// Program generator driven by a recorded choice sequence (the Hypothesis
// design). Every random decision is one `draw(n)` returning 0..n-1, and the
// sequence of results is recorded. Replaying any sequence, even a truncated
// or edited one, still yields a well-typed program, because a missing or
// out-of-range choice falls back deterministically. Choice 0 is always the
// simplest option, so shrinking the sequence toward shorter and smaller
// values shrinks the program.
//
// Termination is structural: a helper calls only helpers declared before it,
// and the only recursion is a self call whose first parameter is fuel that
// strictly decreases toward a guard return. Fuel at outside call sites is a
// literal in 0..MAX_FUEL.

import { SplitMix64 } from './prng.mjs';

export const GENERATOR_VERSION = 'atto.program-fuzz.v2';

export class Choices {
  constructor({ seed = null, replay = null, maxChoices = 50_000 } = {}) {
    this.prng = replay ? null : new SplitMix64(seed ?? 0n);
    this.replay = replay;
    this.i = 0;
    this.record = [];
    this.spans = [];
    this.maxChoices = maxChoices;
  }

  // Record [start, end) of the choices one sub-program consumed, so the
  // shrinker can delete or hoist whole statements and expressions.
  span(f) {
    const start = this.record.length;
    const r = f();
    const end = this.record.length;
    if (end - start > 1) this.spans.push([start, end]);
    return r;
  }

  // List length as a run of "one more?" choices, each 0 = stop, so deleting
  // an element's span leaves a valid, shorter list.
  more() {
    return this.pick([1, 3]) !== 0;
  }

  // Up to max elements; each element's span includes its "one more?" flag.
  list(max, f, min = 0) {
    for (let i = 0; i < max; i++) {
      const go = this.span(() => {
        if (i >= min && !this.more()) return false;
        f(i);
        return true;
      });
      if (!go) break;
    }
  }

  draw(n) {
    if (n <= 1) return 0;
    let v;
    if (this.replay) {
      v = this.i < this.replay.length ? this.replay[this.i] : 0;
      if (v >= n) v %= n;
    } else {
      v = Number(this.prng.below(n));
    }
    this.i++;
    this.record.push(v);
    if (this.record.length > this.maxChoices) throw new Error('choice budget exceeded');
    return v;
  }

  // Index into weights, index 0 the simplest option.
  pick(weights) {
    const total = weights.reduce((a, b) => a + b, 0);
    let r = this.draw(total);
    for (let i = 0; i < weights.length; i++) {
      if (r < weights[i]) return i;
      r -= weights[i];
    }
    return weights.length - 1;
  }

  bool(oneIn) {
    return this.draw(oneIn) === oneIn - 1;
  }
}

// Values near the checked-arithmetic boundaries: 3037000499 is floor(sqrt
// (I64_MAX)), 2^31 and 2^32 catch 32-bit truncation, 2^62 and MAX catch
// overflow detection.
const EDGES = [
  1n, 2n, 7n, 42n, 127n, 128n, 255n, 256n, 65535n, 65536n,
  2147483647n, 2147483648n, 4294967295n, 4294967296n,
  3037000499n, 3037000500n, 4611686018427387903n, 4611686018427387904n,
  9223372036854775806n, 9223372036854775807n,
];

const CMP = ['<', '<=', '>', '>=', '==', '!='];

export const DEFAULTS = {
  maxHelpers: 4,
  maxParams: 3,
  maxStmts: 5,
  maxExprDepth: 4,
  maxIfDepth: 2,
  maxFuel: 6,
  // Shapes to stop generating once they are a known, triaged finding, so a
  // run keeps finding new things. See KNOWN_SHAPES and the README.
  avoid: [],
};

export const KNOWN_SHAPES = {
  'cond-ternary': 'a ternary anywhere inside an `if` condition',
  'else-leading-if': 'an `else` branch whose first statement is an `if`',
  'logic-punct': '`&&` and `||`',
  'logic-punct-xor': '`^^` on two bools',
  'logic-word': '`and` and `or`',
  'logic-word-xor': '`xor`',
  'logic-call': '`And(a, b)` and `Or(a, b)`',
  'logic-call-xor': '`Xor(a, b)`',
};

// Every Boolean operator spelling, with the shape that avoids it. The order
// is part of the format.
const LOGIC_OPS = [
  { op: 'and', form: 'punct', shape: 'logic-punct' },
  { op: 'or', form: 'punct', shape: 'logic-punct' },
  { op: 'and', form: 'call', shape: 'logic-call' },
  { op: 'or', form: 'call', shape: 'logic-call' },
  { op: 'xor', form: 'call', shape: 'logic-call-xor' },
  { op: 'and', form: 'word', shape: 'logic-word' },
  { op: 'or', form: 'word', shape: 'logic-word' },
  { op: 'xor', form: 'word', shape: 'logic-word-xor' },
  { op: 'xor', form: 'punct', shape: 'logic-punct-xor' },
];

export function generate(ch, cfg = {}) {
  cfg = { ...DEFAULTS, ...cfg };
  const avoid = new Set(cfg.avoid);
  for (const a of avoid) if (!(a in KNOWN_SHAPES)) throw new Error(`unknown --avoid shape ${a}`);
  const logicOps = LOGIC_OPS.filter(o => !avoid.has(o.shape));
  const fns = [];

  function literal() {
    switch (ch.pick([6, 3, 1])) {
      case 0: return { k: 'lit', v: BigInt(ch.draw(11)) };
      case 1: return { k: 'lit', v: EDGES[ch.draw(EDGES.length)] };
      default: {
        // Uniform over [0, 2^bits), bits in 1..63, from two 32-bit draws.
        const bits = 1 + ch.draw(63);
        const hi = BigInt(ch.draw(2 ** 31));
        const lo = BigInt(ch.draw(2 ** 32));
        return { k: 'lit', v: ((hi << 32n) | lo) & ((1n << BigInt(bits)) - 1n) };
      }
    }
  }

  // scope: { vars: [{name, t, mutable}], callable: [fn], noTern?: bool }
  function expr(t, depth, scope) {
    return ch.span(() => exprNode(t, depth, scope));
  }

  function exprNode(t, depth, scope) {
    const vars = scope.vars.filter(v => v.t === t);
    const calls = scope.callable.filter(f => f.ret === t);
    const leaf = () => {
      if (vars.length && ch.draw(2) === 1) return { k: 'var', name: vars[ch.draw(vars.length)].name, t };
      return t === 'int' ? literal() : { k: 'bool', v: ch.draw(2) === 1 };
    };
    if (depth <= 0) return leaf();

    if (t === 'int') {
      // leaf, neg, +, -, *, ternary, call
      const w = [4, 1, 3, 3, 2, scope.noTern ? 0 : 1, calls.length ? 2 : 0];
      switch (ch.pick(w)) {
        case 0: return leaf();
        case 1: return { k: 'neg', e: expr('int', depth - 1, scope) };
        case 2: return { k: 'bin', op: '+', a: expr('int', depth - 1, scope), b: expr('int', depth - 1, scope) };
        case 3: return { k: 'bin', op: '-', a: expr('int', depth - 1, scope), b: expr('int', depth - 1, scope) };
        case 4: return { k: 'bin', op: '*', a: expr('int', depth - 1, scope), b: expr('int', depth - 1, scope) };
        case 5: return tern('int', depth, scope);
        default: return callExpr(calls[ch.draw(calls.length)], depth, scope);
      }
    }
    // bool: leaf, comparison, !, bool ==/!=, Boolean operator, ternary, call
    const w = [3, 5, 1, 1, logicOps.length ? 4 : 0, scope.noTern ? 0 : 1, calls.length ? 2 : 0];
    switch (ch.pick(w)) {
      case 0: return leaf();
      case 1: {
        const op = CMP[ch.draw(6)];
        return { k: 'cmp', op, a: expr('int', depth - 1, scope), b: expr('int', depth - 1, scope) };
      }
      case 2: return { k: 'not', e: expr('bool', depth - 1, scope) };
      case 3: {
        const op = ch.draw(2) ? '!=' : '==';
        return { k: 'cmp', op, a: expr('bool', depth - 1, scope), b: expr('bool', depth - 1, scope) };
      }
      case 4: {
        const { op, form } = logicOps[ch.draw(logicOps.length)];
        const a = expr('bool', depth - 1, scope);
        // Whether the right operand of and/or runs shows only when it traps.
        const b = op !== 'xor' && ch.bool(4) ? trapping() : expr('bool', depth - 1, scope);
        return { k: 'logic', op, form, a, b };
      }
      case 5: return tern('bool', depth, scope);
      default: return callExpr(calls[ch.draw(calls.length)], depth, scope);
    }
  }

  // A comparison that always overflows. Ordinary operands rarely do, so
  // without this about 1 program in 600 could expose an eager and/or.
  function trapping() {
    const max = { k: 'lit', v: EDGES.at(-1) };
    const way = ch.draw(3);
    const n = { k: 'lit', v: BigInt(2 + ch.draw(9)) };
    const a = [
      { k: 'bin', op: '+', a: max, b: n },
      { k: 'bin', op: '-', a: { k: 'neg', e: max }, b: n },
      { k: 'bin', op: '*', a: max, b: n },
    ][way];
    return { k: 'cmp', op: CMP[ch.draw(6)], a, b: { k: 'lit', v: 0n } };
  }

  function tern(t, depth, scope) {
    return { k: 'tern', c: expr('bool', depth - 1, scope), a: expr(t, depth - 1, scope), b: expr(t, depth - 1, scope) };
  }

  function callExpr(fn, depth, scope) {
    const args = fn.params.map((p, i) => {
      if (i === 0 && fn.recursive) return { k: 'lit', v: BigInt(ch.draw(cfg.maxFuel + 1)) };
      return expr(p.t, depth - 1, scope);
    });
    return { k: 'call', fn: fn.name, args };
  }

  function exprDepth() {
    return ch.draw(cfg.maxExprDepth + 1);
  }

  function assignStmt(scope) {
    const lets = scope.vars.filter(v => v.mutable);
    if (!lets.length) return null;
    const v = lets[ch.draw(lets.length)];
    return { k: 'assign', name: v.name, e: expr(v.t, exprDepth(), scope) };
  }

  function ifStmt(scope, ifDepth) {
    const c = expr('bool', exprDepth(), avoid.has('cond-ternary') ? { ...scope, noTern: true } : scope);
    const branch = () => {
      const out = [];
      ch.list(3, () => {
        const s = ifDepth < cfg.maxIfDepth && ch.bool(4) ? ifStmt(scope, ifDepth + 1) : assignStmt(scope);
        if (s) out.push(s);
      }, 1);
      return out;
    };
    const then = branch();
    const els = ch.draw(2) ? branch() : null;
    if (els && avoid.has('else-leading-if')) while (els.length && els[0].k === 'if') els.shift();
    if (!then.length) return null;
    return { k: 'if', c, then, else: els && els.length ? els : null };
  }

  // Declarations live at the top level of a body; branches only assign, so
  // the subset never depends on block-scoping rules.
  function body(scope) {
    const out = [];
    let local = 0;
    ch.list(cfg.maxStmts, () => {
      switch (ch.pick([3, 2, 2, 2])) {
        case 0:
        case 1: {
          const t = ch.bool(4) ? 'bool' : 'int';
          const mutable = ch.draw(2) === 1;
          const name = `v${local++}`;
          const e = expr(t, exprDepth(), scope);
          out.push({ k: 'decl', kw: mutable ? 'let' : 'val', name, t, annot: ch.draw(2) === 1, e });
          scope.vars.push({ name, t, mutable });
          break;
        }
        case 2: {
          const s = assignStmt(scope);
          if (s) out.push(s);
          break;
        }
        default: {
          const s = ifStmt(scope, 1);
          if (s) out.push(s);
        }
      }
    });
    return out;
  }

  // The returned expression of a recursive helper contains exactly one self
  // call, with fuel - 1 as its first argument.
  function recursiveResult(fn, scope) {
    const fuel = fn.params[0].name;
    const args = fn.params.map((p, i) =>
      i === 0 ? { k: 'bin', op: '-', a: { k: 'var', name: fuel, t: 'int' }, b: { k: 'lit', v: 1n } } : expr(p.t, exprDepth(), scope));
    const self = { k: 'call', fn: fn.name, args };
    if (fn.ret === 'int') {
      switch (ch.draw(4)) {
        case 0: return self;
        case 1: return { k: 'bin', op: '+', a: expr('int', exprDepth(), scope), b: self };
        case 2: return { k: 'bin', op: '*', a: self, b: expr('int', exprDepth(), scope) };
        default: return { k: 'tern', c: expr('bool', exprDepth(), scope), a: self, b: expr('int', exprDepth(), scope) };
      }
    }
    switch (ch.draw(3)) {
      case 0: return self;
      case 1: return { k: 'not', e: self };
      default: return { k: 'tern', c: expr('bool', exprDepth(), scope), a: self, b: expr('bool', exprDepth(), scope) };
    }
  }

  ch.list(cfg.maxHelpers, h => {
    const recursive = ch.bool(3);
    const params = [];
    if (recursive) params.push({ name: 'fuel', t: 'int' });
    ch.list(cfg.maxParams, i => params.push({ name: `p${i}`, t: ch.bool(3) ? 'bool' : 'int' }));
    const fn = { name: `f${h}`, params, ret: ch.bool(4) ? 'bool' : 'int', recursive, body: [], result: null };
    const scope = { vars: params.map(p => ({ name: p.name, t: p.t, mutable: false })), callable: fns.slice() };
    fn.body = body(scope);
    if (recursive) {
      // Guard last, right before the return, so no statement follows a
      // guarded return.
      const fuelVar = { k: 'var', name: 'fuel', t: 'int' };
      fn.body.push({ k: 'guard', c: { k: 'cmp', op: '<', a: fuelVar, b: { k: 'lit', v: 1n } }, e: expr(fn.ret, exprDepth(), scope) });
      fn.result = recursiveResult(fn, scope);
    } else {
      fn.result = expr(fn.ret, exprDepth(), scope);
    }
    fns.push(fn);
  });

  const mainScope = { vars: [], callable: fns.slice() };
  const main = { name: 'main', params: [], ret: 'int', recursive: false, body: [], result: null };
  main.body = body(mainScope);
  main.result = expr('int', exprDepth(), mainScope);
  fns.push(main);
  return { fns };
}
