// AST, printer and reference evaluator for the generated AttoLang subset.
//
// The evaluator is the oracle. Its semantics are deliberately narrow and
// taken from the spec:
//   - `int` is signed 64-bit with checked arithmetic. Overflow on + - * and
//     unary - is a trap (spec chapter 17), never a wrap.
//   - `c ? a : b` evaluates only the chosen arm, so an overflow in the other
//     arm must not trap.
//   - `&&`, `||`, their word forms and the scalar `And`/`Or` calls stop at the
//     deciding operand; exclusive or evaluates both operands (atto-spec
//     docs/CANONICAL_BOOLEAN_OPERATORS_V1.md). Which spellings are Boolean
//     operators follows the language owner's decision of 2026-12-19.
//   - The subset has no side effects other than traps, so evaluation order
//     between operands is not observable.
// Anything whose meaning is unsettled (int `/`, `%`, MIN literal
// spelling) is never generated.

export const I64_MIN = -(1n << 63n);
export const I64_MAX = (1n << 63n) - 1n;

export class Trap extends Error {
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}

class Budget extends Error {}

function checked(v, what) {
  if (v < I64_MIN || v > I64_MAX) throw new Trap(`overflow in ${what}`);
  return v;
}

// ---------------------------------------------------------------- evaluator

// eagerLogic is a deliberately wrong and/or that evaluates both operands. The
// tests use it to check that generated programs can expose that bug.
export function evaluate(program, { maxCalls = 1_000_000, eagerLogic = false } = {}) {
  const fns = new Map(program.fns.map(f => [f.name, f]));
  let calls = 0;

  function expr(e, env) {
    switch (e.k) {
      case 'lit': return e.v;
      case 'bool': return e.v;
      case 'var': return env.get(e.name);
      case 'neg': return checked(-expr(e.e, env), 'unary -');
      case 'not': return !expr(e.e, env);
      case 'bin': {
        const a = expr(e.a, env), b = expr(e.b, env);
        if (e.op === '+') return checked(a + b, '+');
        if (e.op === '-') return checked(a - b, '-');
        return checked(a * b, '*');
      }
      case 'cmp': {
        const a = expr(e.a, env), b = expr(e.b, env);
        switch (e.op) {
          case '<': return a < b;
          case '<=': return a <= b;
          case '>': return a > b;
          case '>=': return a >= b;
          case '==': return a === b;
          case '!=': return a !== b;
        }
        throw new Error(`bad cmp ${e.op}`);
      }
      case 'logic': {
        const a = expr(e.a, env);
        if (eagerLogic) expr(e.b, env);
        if (e.op === 'and') return a && expr(e.b, env);
        if (e.op === 'or') return a || expr(e.b, env);
        return a !== expr(e.b, env);
      }
      case 'tern': return expr(e.c, env) ? expr(e.a, env) : expr(e.b, env);
      case 'call': {
        const args = e.args.map(a => expr(a, env));
        return call(fns.get(e.fn), args);
      }
    }
    throw new Error(`bad expr ${e.k}`);
  }

  // Returns undefined to fall through, or { ret: value } for a guard return.
  function stmts(list, env) {
    for (const s of list) {
      const r = stmt(s, env);
      if (r) return r;
    }
    return undefined;
  }

  function stmt(s, env) {
    switch (s.k) {
      case 'decl': env.set(s.name, expr(s.e, env)); return undefined;
      case 'assign': env.set(s.name, expr(s.e, env)); return undefined;
      case 'if':
        if (expr(s.c, env)) return stmts(s.then, env);
        return s.else ? stmts(s.else, env) : undefined;
      case 'guard':
        return expr(s.c, env) ? { ret: expr(s.e, env) } : undefined;
    }
    throw new Error(`bad stmt ${s.k}`);
  }

  function call(fn, args) {
    if (++calls > maxCalls) throw new Budget();
    const env = new Map(fn.params.map((p, i) => [p.name, args[i]]));
    const r = stmts(fn.body, env);
    return r ? r.ret : expr(fn.result, env);
  }

  try {
    return { kind: 'value', value: call(fns.get('main'), []) };
  } catch (err) {
    if (err instanceof Trap) return { kind: 'trap', reason: err.reason };
    if (err instanceof Budget) return { kind: 'unbounded' };
    throw err;
  }
}

// ------------------------------------------------------------------ printer

// Precedence used only in `parens: 'arith'` mode, and only between + - *,
// whose relative precedence and left associativity the corpus already pins
// (programs/02-operator-precedence). Every other compound operand is
// parenthesized, so the oracle never depends on an unsettled precedence.
const ARITH_PREC = { '+': 1, '-': 1, '*': 2 };

// Spelling of each Boolean operator, by form.
const LOGIC = {
  punct: { and: '&&', or: '||', xor: '^^' },
  word: { and: 'and', or: 'or', xor: 'xor' },
  call: { and: 'And', or: 'Or', xor: 'Xor' },
};

function atomic(e) {
  if (e.k === 'logic') return e.form === 'call';
  return e.k === 'lit' || e.k === 'bool' || e.k === 'var' || e.k === 'call';
}

export function printExpr(e, opts = {}) {
  const mode = opts.parens || 'arith';
  const p = x => printExpr(x, opts);
  const wrap = x => (atomic(x) ? p(x) : `(${p(x)})`);

  switch (e.k) {
    case 'lit': return e.v.toString();
    case 'bool': return e.v ? 'true' : 'false';
    case 'var': return e.name;
    case 'neg': return `-${wrap(e.e)}`;
    case 'not': return `!${wrap(e.e)}`;
    case 'bin': {
      if (mode !== 'arith') return `${wrap(e.a)} ${e.op} ${wrap(e.b)}`;
      const prec = ARITH_PREC[e.op];
      const side = (x, right) => {
        if (x.k !== 'bin') return wrap(x);
        const xp = ARITH_PREC[x.op];
        const need = xp < prec || (right && xp === prec);
        return need ? `(${p(x)})` : p(x);
      };
      return `${side(e.a, false)} ${e.op} ${side(e.b, true)}`;
    }
    case 'cmp': return `${wrap(e.a)} ${e.op} ${wrap(e.b)}`;
    case 'logic': {
      const s = LOGIC[e.form][e.op];
      return e.form === 'call' ? `${s}(${p(e.a)}, ${p(e.b)})` : `${wrap(e.a)} ${s} ${wrap(e.b)}`;
    }
    case 'tern': return `${wrap(e.c)} ? ${wrap(e.a)} : ${wrap(e.b)}`;
    case 'call': return `${e.fn}(${e.args.map(p).join(', ')})`;
  }
  throw new Error(`bad expr ${e.k}`);
}

function printCond(c, opts) {
  return c.k === 'tern' ? `(${printExpr(c, opts)})` : printExpr(c, opts);
}

function printStmts(list, indent, opts, out) {
  const pad = '  '.repeat(indent);
  for (const s of list) {
    switch (s.k) {
      case 'decl': {
        const annot = s.annot ? `: ${s.t}` : '';
        out.push(`${pad}${s.kw} ${s.name}${annot} = ${printExpr(s.e, opts)};`);
        break;
      }
      case 'assign':
        out.push(`${pad}${s.name} = ${printExpr(s.e, opts)};`);
        break;
      case 'if':
        out.push(`${pad}if ${printCond(s.c, opts)} then`);
        printStmts(s.then, indent + 1, opts, out);
        if (s.else) {
          out.push(`${pad}else`);
          printStmts(s.else, indent + 1, opts, out);
        }
        out.push(`${pad}fi`);
        break;
      case 'guard':
        out.push(`${pad}if ${printCond(s.c, opts)} then return ${printExpr(s.e, opts)}; fi`);
        break;
      default:
        throw new Error(`bad stmt ${s.k}`);
    }
  }
}

export function printProgram(program, opts = {}) {
  const out = [];
  if (opts.header) for (const line of opts.header) out.push(`// ${line}`);
  for (const fn of program.fns) {
    const params = fn.params.map(q => `${q.t} ${q.name}`).join(', ');
    const pub = fn.name === 'main' ? 'pub ' : '';
    out.push(`${pub}fnc ${fn.name}(${params}): ${fn.ret} {`);
    printStmts(fn.body, 1, opts, out);
    out.push(`  return ${printExpr(fn.result, opts)};`);
    out.push('}');
  }
  return out.join('\n') + '\n';
}
