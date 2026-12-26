//! Program generator driven by a recorded choice sequence (the Hypothesis
//! design). Every random decision is one `draw(n)` returning 0..n-1, and the
//! results are recorded. Replaying any sequence, even a truncated or edited
//! one, yields a well-typed program, because a missing or out-of-range
//! choice falls back deterministically. Choice 0 is always the simplest
//! option, so shrinking the sequence shrinks the program.
//!
//! Termination is structural: a helper calls only helpers declared before
//! it, and the only recursion is a self call whose first parameter, `fuel`,
//! strictly decreases toward a guard return. Fuel at every outside call site
//! is a literal in 0..=max_fuel.
//!
//! The order of draws is part of the format: it must match the JS reference
//! (tools/program-fuzz-v1/gen.mjs) exactly, which the golden fixture checks.

use crate::lang::{Arith, Cmp, Expr, Form, Func, Logic, Program, Stmt, Ty};
use crate::prng::SplitMix64;

pub const GENERATOR_VERSION: &str = "atto.program-fuzz.v2";

pub struct Choices {
    prng: Option<SplitMix64>,
    replay: Option<Vec<u64>>,
    i: usize,
    pub record: Vec<u64>,
    /// [start, end) of the choices each statement, expression and list
    /// element consumed, in post-order; only spans longer than one choice.
    pub spans: Vec<(usize, usize)>,
}

impl Choices {
    pub fn seeded(seed: u64) -> Self {
        Self { prng: Some(SplitMix64::new(seed)), replay: None, i: 0, record: Vec::new(), spans: Vec::new() }
    }

    pub fn replay(seq: Vec<u64>) -> Self {
        Self { prng: None, replay: Some(seq), i: 0, record: Vec::new(), spans: Vec::new() }
    }

    pub fn draw(&mut self, n: u64) -> u64 {
        if n <= 1 {
            return 0;
        }
        let v = match (&self.replay, &mut self.prng) {
            (Some(seq), _) => {
                let v = seq.get(self.i).copied().unwrap_or(0);
                if v >= n {
                    v % n
                } else {
                    v
                }
            }
            (None, Some(prng)) => prng.below(n),
            (None, None) => unreachable!(),
        };
        self.i += 1;
        self.record.push(v);
        v
    }

    fn index(&mut self, len: usize) -> usize {
        self.draw(len as u64) as usize
    }

    /// Index into weights, index 0 the simplest option.
    pub fn pick(&mut self, weights: &[u64]) -> usize {
        let total: u64 = weights.iter().sum();
        let mut r = self.draw(total);
        for (i, w) in weights.iter().enumerate() {
            if r < *w {
                return i;
            }
            r -= w;
        }
        weights.len() - 1
    }

    pub fn one_in(&mut self, n: u64) -> bool {
        self.draw(n) == n - 1
    }

    /// One element of a list: "one more?" as 0 = stop.
    fn more(&mut self) -> bool {
        self.pick(&[1, 3]) != 0
    }

    fn begin(&self) -> usize {
        self.record.len()
    }

    fn end(&mut self, start: usize) {
        let end = self.record.len();
        if end - start > 1 {
            self.spans.push((start, end));
        }
    }
}

/// Values near the checked-arithmetic boundaries: 3037000499 is
/// floor(sqrt(i64::MAX)), 2^31 and 2^32 catch 32-bit truncation, 2^62 and
/// MAX catch overflow detection.
const EDGES: [i64; 20] = [
    1, 2, 7, 42, 127, 128, 255, 256, 65535, 65536, 2147483647, 2147483648, 4294967295, 4294967296,
    3037000499, 3037000500, 4611686018427387903, 4611686018427387904, 9223372036854775806,
    9223372036854775807,
];

/// Shapes to stop generating once they are a known, triaged finding.
pub const KNOWN_SHAPES: [(&str, &str); 8] = [
    ("cond-ternary", "a ternary anywhere inside an `if` condition"),
    ("else-leading-if", "an `else` branch whose first statement is an `if`"),
    ("logic-punct", "`&&` and `||`"),
    ("logic-punct-xor", "`^^` on two bools"),
    ("logic-word", "`and` and `or`"),
    ("logic-word-xor", "`xor`"),
    ("logic-call", "`And(a, b)` and `Or(a, b)`"),
    ("logic-call-xor", "`Xor(a, b)`"),
];

/// Every Boolean operator spelling, with the shape that avoids it. The order
/// is part of the format.
const LOGIC_OPS: [(Logic, Form, &str); 9] = [
    (Logic::And, Form::Punct, "logic-punct"),
    (Logic::Or, Form::Punct, "logic-punct"),
    (Logic::And, Form::Call, "logic-call"),
    (Logic::Or, Form::Call, "logic-call"),
    (Logic::Xor, Form::Call, "logic-call-xor"),
    (Logic::And, Form::Word, "logic-word"),
    (Logic::Or, Form::Word, "logic-word"),
    (Logic::Xor, Form::Word, "logic-word-xor"),
    (Logic::Xor, Form::Punct, "logic-punct-xor"),
];

#[derive(Clone, Debug)]
pub struct GenConfig {
    pub max_helpers: usize,
    pub max_params: usize,
    pub max_stmts: usize,
    pub max_expr_depth: u64,
    pub max_if_depth: u32,
    pub max_fuel: u64,
    pub avoid: Vec<String>,
}

impl Default for GenConfig {
    fn default() -> Self {
        Self { max_helpers: 4, max_params: 3, max_stmts: 5, max_expr_depth: 4, max_if_depth: 2, max_fuel: 6, avoid: Vec::new() }
    }
}

impl GenConfig {
    pub fn with_avoid(avoid: Vec<String>) -> Result<Self, String> {
        for a in &avoid {
            if !KNOWN_SHAPES.iter().any(|(k, _)| k == a) {
                return Err(format!("unknown --avoid shape {a}"));
            }
        }
        Ok(Self { avoid, ..Self::default() })
    }
    fn avoids(&self, shape: &str) -> bool {
        self.avoid.iter().any(|a| a == shape)
    }
}

#[derive(Clone)]
struct Sig {
    name: String,
    params: Vec<Ty>,
    ret: Ty,
    recursive: bool,
}

#[derive(Clone)]
struct VarInfo {
    name: String,
    t: Ty,
    mutable: bool,
}

#[derive(Clone)]
struct Scope {
    vars: Vec<VarInfo>,
    callable: Vec<Sig>,
    no_tern: bool,
}

struct Gen<'a> {
    ch: &'a mut Choices,
    cfg: &'a GenConfig,
    /// LOGIC_OPS without the avoided spellings.
    logic_ops: Vec<(Logic, Form)>,
}

impl Gen<'_> {
    fn literal(&mut self) -> Expr {
        match self.ch.pick(&[6, 3, 1]) {
            0 => Expr::Lit(self.ch.draw(11) as i64),
            1 => Expr::Lit(EDGES[self.ch.index(EDGES.len())]),
            _ => {
                // Uniform over [0, 2^bits), bits in 1..=63, from two 32-bit draws.
                let bits = 1 + self.ch.draw(63);
                let hi = self.ch.draw(1 << 31);
                let lo = self.ch.draw(1 << 32);
                Expr::Lit((((hi << 32) | lo) & ((1u64 << bits) - 1)) as i64)
            }
        }
    }

    fn expr(&mut self, t: Ty, depth: u64, scope: &Scope) -> Expr {
        let start = self.ch.begin();
        let e = self.expr_node(t, depth, scope);
        self.ch.end(start);
        e
    }

    fn leaf(&mut self, t: Ty, vars: &[&VarInfo]) -> Expr {
        if !vars.is_empty() && self.ch.draw(2) == 1 {
            return Expr::Var(vars[self.ch.index(vars.len())].name.clone());
        }
        match t {
            Ty::Int => self.literal(),
            Ty::Bool => Expr::Bool(self.ch.draw(2) == 1),
        }
    }

    fn expr_node(&mut self, t: Ty, depth: u64, scope: &Scope) -> Expr {
        let vars: Vec<&VarInfo> = scope.vars.iter().filter(|v| v.t == t).collect();
        let calls: Vec<&Sig> = scope.callable.iter().filter(|f| f.ret == t).collect();
        if depth == 0 {
            return self.leaf(t, &vars);
        }
        let d = depth - 1;
        let tern_w = if scope.no_tern { 0 } else { 1 };
        let logic_w = if self.logic_ops.is_empty() { 0 } else { 4 };
        let call_w = if calls.is_empty() { 0 } else { 2 };
        let sub = |g: &mut Self, t| Box::new(g.expr(t, d, scope));
        match t {
            Ty::Int => match self.ch.pick(&[4, 1, 3, 3, 2, tern_w, call_w]) {
                0 => self.leaf(t, &vars),
                1 => Expr::Neg(sub(self, Ty::Int)),
                2 => Expr::Bin(Arith::Add, sub(self, Ty::Int), sub(self, Ty::Int)),
                3 => Expr::Bin(Arith::Sub, sub(self, Ty::Int), sub(self, Ty::Int)),
                4 => Expr::Bin(Arith::Mul, sub(self, Ty::Int), sub(self, Ty::Int)),
                5 => self.tern(t, depth, scope),
                _ => {
                    let f = calls[self.ch.index(calls.len())].clone();
                    self.call(&f, depth, scope)
                }
            },
            Ty::Bool => match self.ch.pick(&[3, 5, 1, 1, logic_w, tern_w, call_w]) {
                0 => self.leaf(t, &vars),
                1 => {
                    let op = Cmp::ORDER[self.ch.index(6)];
                    Expr::Cmp(op, sub(self, Ty::Int), sub(self, Ty::Int))
                }
                2 => Expr::Not(sub(self, Ty::Bool)),
                3 => {
                    let op = if self.ch.draw(2) != 0 { Cmp::Ne } else { Cmp::Eq };
                    Expr::Cmp(op, sub(self, Ty::Bool), sub(self, Ty::Bool))
                }
                4 => {
                    let (op, form) = self.logic_ops[self.ch.index(self.logic_ops.len())];
                    let a = sub(self, Ty::Bool);
                    // Whether the right operand of and/or runs shows only when it traps.
                    let b = if op != Logic::Xor && self.ch.one_in(4) { Box::new(self.trapping()) } else { sub(self, Ty::Bool) };
                    Expr::Logic(op, form, a, b)
                }
                5 => self.tern(t, depth, scope),
                _ => {
                    let f = calls[self.ch.index(calls.len())].clone();
                    self.call(&f, depth, scope)
                }
            },
        }
    }

    /// A comparison that always overflows. Ordinary operands rarely do, so
    /// without this about 1 program in 600 could expose an eager and/or.
    fn trapping(&mut self) -> Expr {
        let max = Box::new(Expr::Lit(i64::MAX));
        let way = self.ch.draw(3);
        let n = Box::new(Expr::Lit(2 + self.ch.draw(9) as i64));
        let a = match way {
            0 => Expr::Bin(Arith::Add, max, n),
            1 => Expr::Bin(Arith::Sub, Box::new(Expr::Neg(max)), n),
            _ => Expr::Bin(Arith::Mul, max, n),
        };
        let op = Cmp::ORDER[self.ch.index(6)];
        Expr::Cmp(op, Box::new(a), Box::new(Expr::Lit(0)))
    }

    fn tern(&mut self, t: Ty, depth: u64, scope: &Scope) -> Expr {
        let c = self.expr(Ty::Bool, depth - 1, scope);
        let a = self.expr(t, depth - 1, scope);
        let b = self.expr(t, depth - 1, scope);
        Expr::Tern(Box::new(c), Box::new(a), Box::new(b))
    }

    fn call(&mut self, f: &Sig, depth: u64, scope: &Scope) -> Expr {
        let mut args = Vec::with_capacity(f.params.len());
        for (i, p) in f.params.iter().enumerate() {
            if i == 0 && f.recursive {
                args.push(Expr::Lit(self.ch.draw(self.cfg.max_fuel + 1) as i64));
            } else {
                args.push(self.expr(*p, depth - 1, scope));
            }
        }
        Expr::Call(f.name.clone(), args)
    }

    fn expr_depth(&mut self) -> u64 {
        self.ch.draw(self.cfg.max_expr_depth + 1)
    }

    fn assign(&mut self, scope: &Scope) -> Option<Stmt> {
        let lets: Vec<&VarInfo> = scope.vars.iter().filter(|v| v.mutable).collect();
        if lets.is_empty() {
            return None;
        }
        let v = lets[self.ch.index(lets.len())].clone();
        let d = self.expr_depth();
        Some(Stmt::Assign { name: v.name, e: self.expr(v.t, d, scope) })
    }

    fn branch(&mut self, scope: &Scope, if_depth: u32) -> Vec<Stmt> {
        let mut out = Vec::new();
        for i in 0..3 {
            let start = self.ch.begin();
            if i >= 1 && !self.ch.more() {
                self.ch.end(start);
                break;
            }
            let s = if if_depth < self.cfg.max_if_depth && self.ch.one_in(4) {
                self.if_stmt(scope, if_depth + 1)
            } else {
                self.assign(scope)
            };
            out.extend(s);
            self.ch.end(start);
        }
        out
    }

    fn if_stmt(&mut self, scope: &Scope, if_depth: u32) -> Option<Stmt> {
        let d = self.expr_depth();
        let c = if self.cfg.avoids("cond-ternary") {
            let cond_scope = Scope { no_tern: true, ..scope.clone() };
            self.expr(Ty::Bool, d, &cond_scope)
        } else {
            self.expr(Ty::Bool, d, scope)
        };
        let then = self.branch(scope, if_depth);
        let mut els = if self.ch.draw(2) != 0 { Some(self.branch(scope, if_depth)) } else { None };
        if let Some(e) = els.as_mut() {
            if self.cfg.avoids("else-leading-if") {
                while matches!(e.first(), Some(Stmt::If { .. })) {
                    e.remove(0);
                }
            }
        }
        if then.is_empty() {
            return None;
        }
        Some(Stmt::If { c, then, els: els.filter(|e| !e.is_empty()) })
    }

    /// Declarations live at the top level of a body; branches only assign,
    /// so the subset never depends on block-scoping rules.
    fn body(&mut self, scope: &mut Scope) -> Vec<Stmt> {
        let mut out = Vec::new();
        let mut local = 0;
        for _ in 0..self.cfg.max_stmts {
            let start = self.ch.begin();
            if !self.ch.more() {
                self.ch.end(start);
                break;
            }
            match self.ch.pick(&[3, 2, 2, 2]) {
                0 | 1 => {
                    let t = if self.ch.one_in(4) { Ty::Bool } else { Ty::Int };
                    let mutable = self.ch.draw(2) == 1;
                    let name = format!("v{local}");
                    local += 1;
                    let d = self.expr_depth();
                    let e = self.expr(t, d, scope);
                    let annot = self.ch.draw(2) == 1;
                    out.push(Stmt::Decl { mutable, name: name.clone(), t, annot, e });
                    scope.vars.push(VarInfo { name, t, mutable });
                }
                2 => out.extend(self.assign(scope)),
                _ => out.extend(self.if_stmt(scope, 1)),
            }
            self.ch.end(start);
        }
        out
    }

    /// The returned expression of a recursive helper contains exactly one
    /// self call, with `fuel - 1` as its first argument.
    fn recursive_result(&mut self, sig: &Sig, scope: &Scope) -> Expr {
        let mut args = Vec::new();
        for (i, p) in sig.params.iter().enumerate() {
            if i == 0 {
                args.push(Expr::Bin(Arith::Sub, Box::new(Expr::Var("fuel".into())), Box::new(Expr::Lit(1))));
            } else {
                let d = self.expr_depth();
                args.push(self.expr(*p, d, scope));
            }
        }
        let me = Box::new(Expr::Call(sig.name.clone(), args));
        let e = |g: &mut Self, t| {
            let d = g.expr_depth();
            Box::new(g.expr(t, d, scope))
        };
        match sig.ret {
            Ty::Int => match self.ch.draw(4) {
                0 => *me,
                1 => Expr::Bin(Arith::Add, e(self, Ty::Int), me),
                2 => Expr::Bin(Arith::Mul, me, e(self, Ty::Int)),
                _ => {
                    let c = e(self, Ty::Bool);
                    Expr::Tern(c, me, e(self, Ty::Int))
                }
            },
            Ty::Bool => match self.ch.draw(3) {
                0 => *me,
                1 => Expr::Not(me),
                _ => {
                    let c = e(self, Ty::Bool);
                    Expr::Tern(c, me, e(self, Ty::Bool))
                }
            },
        }
    }

    fn helper(&mut self, h: usize, sigs: &[Sig]) -> Func {
        let recursive = self.ch.one_in(3);
        let mut params: Vec<(String, Ty)> = Vec::new();
        if recursive {
            params.push(("fuel".into(), Ty::Int));
        }
        for i in 0..self.cfg.max_params {
            let start = self.ch.begin();
            if !self.ch.more() {
                self.ch.end(start);
                break;
            }
            let t = if self.ch.one_in(3) { Ty::Bool } else { Ty::Int };
            params.push((format!("p{i}"), t));
            self.ch.end(start);
        }
        let ret = if self.ch.one_in(4) { Ty::Bool } else { Ty::Int };
        let sig = Sig { name: format!("f{h}"), params: params.iter().map(|p| p.1).collect(), ret, recursive };
        let mut scope = Scope {
            vars: params.iter().map(|(n, t)| VarInfo { name: n.clone(), t: *t, mutable: false }).collect(),
            callable: sigs.to_vec(),
            no_tern: false,
        };
        let mut body = self.body(&mut scope);
        let result = if recursive {
            // Guard last, right before the return, so no statement follows
            // a guarded return.
            let d = self.expr_depth();
            let e = self.expr(ret, d, &scope);
            let c = Expr::Cmp(Cmp::Lt, Box::new(Expr::Var("fuel".into())), Box::new(Expr::Lit(1)));
            body.push(Stmt::Guard { c, e });
            self.recursive_result(&sig, &scope)
        } else {
            let d = self.expr_depth();
            self.expr(ret, d, &scope)
        };
        Func { name: sig.name, params, ret, recursive, body, result }
    }
}

pub fn generate(ch: &mut Choices, cfg: &GenConfig) -> Program {
    let logic_ops = LOGIC_OPS.iter().filter(|(.., shape)| !cfg.avoids(shape)).map(|&(op, form, _)| (op, form)).collect();
    let mut g = Gen { ch, cfg, logic_ops };
    let mut fns: Vec<Func> = Vec::new();
    let mut sigs: Vec<Sig> = Vec::new();
    for h in 0..cfg.max_helpers {
        let start = g.ch.begin();
        if !g.ch.more() {
            g.ch.end(start);
            break;
        }
        let f = g.helper(h, &sigs);
        sigs.push(Sig { name: f.name.clone(), params: f.params.iter().map(|p| p.1).collect(), ret: f.ret, recursive: f.recursive });
        fns.push(f);
        g.ch.end(start);
    }
    let mut scope = Scope { vars: Vec::new(), callable: sigs, no_tern: false };
    let body = g.body(&mut scope);
    let d = g.expr_depth();
    let result = g.expr(Ty::Int, d, &scope);
    fns.push(Func { name: "main".into(), params: Vec::new(), ret: Ty::Int, recursive: false, body, result });
    Program { fns }
}
