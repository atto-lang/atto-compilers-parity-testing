//! AST, printer and reference evaluator for the generated AttoLang subset.
//!
//! The evaluator is the oracle, with deliberately narrow semantics taken
//! from the spec:
//! - `int` is signed 64-bit with checked arithmetic: overflow on `+ - *` and
//!   unary `-` traps (spec chapter 17), never wraps.
//! - `c ? a : b` evaluates only the chosen arm.
//! - `&&`, `||`, their word forms and the scalar `And`/`Or` calls stop at the
//!   deciding operand; exclusive or evaluates both operands (atto-spec
//!   docs/CANONICAL_BOOLEAN_OPERATORS_V1.md). Which spellings are Boolean
//!   operators follows the language owner's decision of 2026-12-19.
//! - The subset has no side effects other than traps, so the order of
//!   evaluating operands is not observable.
//!
//! Constructs whose meaning is unsettled (int `/`, `%`, the
//! spelling of an i64::MIN literal) are never generated.

use std::collections::HashMap;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Ty {
    Int,
    Bool,
}

impl Ty {
    pub fn name(self) -> &'static str {
        match self {
            Ty::Int => "int",
            Ty::Bool => "bool",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Arith {
    Add,
    Sub,
    Mul,
}

impl Arith {
    fn sym(self) -> &'static str {
        match self {
            Arith::Add => "+",
            Arith::Sub => "-",
            Arith::Mul => "*",
        }
    }
    fn prec(self) -> u8 {
        match self {
            Arith::Add | Arith::Sub => 1,
            Arith::Mul => 2,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Cmp {
    Lt,
    Le,
    Gt,
    Ge,
    Eq,
    Ne,
}

impl Cmp {
    pub const ORDER: [Cmp; 6] = [Cmp::Lt, Cmp::Le, Cmp::Gt, Cmp::Ge, Cmp::Eq, Cmp::Ne];
    fn sym(self) -> &'static str {
        match self {
            Cmp::Lt => "<",
            Cmp::Le => "<=",
            Cmp::Gt => ">",
            Cmp::Ge => ">=",
            Cmp::Eq => "==",
            Cmp::Ne => "!=",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Logic {
    And,
    Or,
    Xor,
}

/// How a Boolean operator is spelled.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Form {
    Punct,
    Word,
    Call,
}

impl Logic {
    fn spelling(self, form: Form) -> &'static str {
        match (form, self) {
            (Form::Punct, Logic::And) => "&&",
            (Form::Punct, Logic::Or) => "||",
            (Form::Punct, Logic::Xor) => "^^",
            (Form::Word, Logic::And) => "and",
            (Form::Word, Logic::Or) => "or",
            (Form::Word, Logic::Xor) => "xor",
            (Form::Call, Logic::And) => "And",
            (Form::Call, Logic::Or) => "Or",
            (Form::Call, Logic::Xor) => "Xor",
        }
    }
}

#[derive(Clone, Debug)]
pub enum Expr {
    /// Always non-negative; negative values are `Neg(Lit)`.
    Lit(i64),
    Bool(bool),
    Var(String),
    Neg(Box<Expr>),
    Not(Box<Expr>),
    Bin(Arith, Box<Expr>, Box<Expr>),
    Cmp(Cmp, Box<Expr>, Box<Expr>),
    Logic(Logic, Form, Box<Expr>, Box<Expr>),
    Tern(Box<Expr>, Box<Expr>, Box<Expr>),
    Call(String, Vec<Expr>),
}

#[derive(Clone, Debug)]
pub enum Stmt {
    Decl { mutable: bool, name: String, t: Ty, annot: bool, e: Expr },
    Assign { name: String, e: Expr },
    If { c: Expr, then: Vec<Stmt>, els: Option<Vec<Stmt>> },
    /// `if c then return e; fi`
    Guard { c: Expr, e: Expr },
}

#[derive(Clone, Debug)]
pub struct Func {
    pub name: String,
    pub params: Vec<(String, Ty)>,
    pub ret: Ty,
    pub recursive: bool,
    pub body: Vec<Stmt>,
    pub result: Expr,
}

#[derive(Clone, Debug)]
pub struct Program {
    pub fns: Vec<Func>,
}

// ---------------------------------------------------------------- evaluator

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Outcome {
    Value(i64),
    Trap(String),
    /// The call budget ran out; the generator should make this impossible.
    Unbounded,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Val {
    I(i64),
    B(bool),
}

impl Val {
    fn int(self) -> i64 {
        match self {
            Val::I(v) => v,
            Val::B(_) => panic!("ill-typed program: expected int"),
        }
    }
    fn bool(self) -> bool {
        match self {
            Val::B(v) => v,
            Val::I(_) => panic!("ill-typed program: expected bool"),
        }
    }
}

enum Stop {
    Trap(String),
    Budget,
}

struct Eval<'a> {
    fns: HashMap<&'a str, &'a Func>,
    calls: u64,
    max_calls: u64,
}

fn checked(v: Option<i64>, what: &str) -> Result<Val, Stop> {
    v.map(Val::I).ok_or_else(|| Stop::Trap(format!("overflow in {what}")))
}

impl<'a> Eval<'a> {
    fn expr(&mut self, e: &Expr, env: &HashMap<String, Val>) -> Result<Val, Stop> {
        Ok(match e {
            Expr::Lit(v) => Val::I(*v),
            Expr::Bool(v) => Val::B(*v),
            Expr::Var(n) => *env.get(n).expect("unbound variable"),
            Expr::Neg(x) => return checked(self.expr(x, env)?.int().checked_neg(), "unary -"),
            Expr::Not(x) => Val::B(!self.expr(x, env)?.bool()),
            Expr::Bin(op, a, b) => {
                let a = self.expr(a, env)?.int();
                let b = self.expr(b, env)?.int();
                return match op {
                    Arith::Add => checked(a.checked_add(b), "+"),
                    Arith::Sub => checked(a.checked_sub(b), "-"),
                    Arith::Mul => checked(a.checked_mul(b), "*"),
                };
            }
            Expr::Cmp(op, a, b) => {
                let a = self.expr(a, env)?;
                let b = self.expr(b, env)?;
                Val::B(match op {
                    Cmp::Lt => a.int() < b.int(),
                    Cmp::Le => a.int() <= b.int(),
                    Cmp::Gt => a.int() > b.int(),
                    Cmp::Ge => a.int() >= b.int(),
                    Cmp::Eq => a == b,
                    Cmp::Ne => a != b,
                })
            }
            Expr::Logic(op, _, a, b) => {
                let a = self.expr(a, env)?.bool();
                Val::B(match op {
                    Logic::And => a && self.expr(b, env)?.bool(),
                    Logic::Or => a || self.expr(b, env)?.bool(),
                    Logic::Xor => a != self.expr(b, env)?.bool(),
                })
            }
            Expr::Tern(c, a, b) => {
                if self.expr(c, env)?.bool() {
                    self.expr(a, env)?
                } else {
                    self.expr(b, env)?
                }
            }
            Expr::Call(name, args) => {
                let mut vals = Vec::with_capacity(args.len());
                for a in args {
                    vals.push(self.expr(a, env)?);
                }
                let f = self.fns[name.as_str()];
                self.call(f, vals)?
            }
        })
    }

    /// Ok(Some(v)) is a guard return.
    fn stmts(&mut self, list: &[Stmt], env: &mut HashMap<String, Val>) -> Result<Option<Val>, Stop> {
        for s in list {
            match s {
                Stmt::Decl { name, e, .. } | Stmt::Assign { name, e } => {
                    let v = self.expr(e, env)?;
                    env.insert(name.clone(), v);
                }
                Stmt::If { c, then, els } => {
                    let r = if self.expr(c, env)?.bool() {
                        self.stmts(then, env)?
                    } else if let Some(els) = els {
                        self.stmts(els, env)?
                    } else {
                        None
                    };
                    if r.is_some() {
                        return Ok(r);
                    }
                }
                Stmt::Guard { c, e } => {
                    if self.expr(c, env)?.bool() {
                        return Ok(Some(self.expr(e, env)?));
                    }
                }
            }
        }
        Ok(None)
    }

    fn call(&mut self, f: &Func, args: Vec<Val>) -> Result<Val, Stop> {
        self.calls += 1;
        if self.calls > self.max_calls {
            return Err(Stop::Budget);
        }
        let mut env: HashMap<String, Val> =
            f.params.iter().map(|(n, _)| n.clone()).zip(args).collect();
        match self.stmts(&f.body, &mut env)? {
            Some(v) => Ok(v),
            None => self.expr(&f.result, &env),
        }
    }
}

pub fn evaluate(p: &Program) -> Outcome {
    let mut ev = Eval {
        fns: p.fns.iter().map(|f| (f.name.as_str(), f)).collect(),
        calls: 0,
        max_calls: 1_000_000,
    };
    let main = ev.fns["main"];
    match ev.call(main, Vec::new()) {
        Ok(v) => Outcome::Value(v.int()),
        Err(Stop::Trap(r)) => Outcome::Trap(r),
        Err(Stop::Budget) => Outcome::Unbounded,
    }
}

// ------------------------------------------------------------------ printer

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Parens {
    /// Rely only on `+ - *` precedence and left associativity, which the
    /// corpus already pins (programs/02-operator-precedence); parenthesize
    /// every other compound operand.
    Arith,
    Full,
}

impl Parens {
    pub fn name(self) -> &'static str {
        match self {
            Parens::Arith => "arith",
            Parens::Full => "full",
        }
    }
}

fn atomic(e: &Expr) -> bool {
    matches!(e, Expr::Lit(_) | Expr::Bool(_) | Expr::Var(_) | Expr::Call(..) | Expr::Logic(_, Form::Call, ..))
}

fn wrap(e: &Expr, mode: Parens) -> String {
    if atomic(e) {
        print_expr(e, mode)
    } else {
        format!("({})", print_expr(e, mode))
    }
}

pub fn print_expr(e: &Expr, mode: Parens) -> String {
    match e {
        Expr::Lit(v) => v.to_string(),
        Expr::Bool(v) => v.to_string(),
        Expr::Var(n) => n.clone(),
        Expr::Neg(x) => format!("-{}", wrap(x, mode)),
        Expr::Not(x) => format!("!{}", wrap(x, mode)),
        Expr::Bin(op, a, b) => {
            if mode != Parens::Arith {
                return format!("{} {} {}", wrap(a, mode), op.sym(), wrap(b, mode));
            }
            let side = |x: &Expr, right: bool| match x {
                Expr::Bin(xop, ..) => {
                    let need = xop.prec() < op.prec() || (right && xop.prec() == op.prec());
                    if need {
                        format!("({})", print_expr(x, mode))
                    } else {
                        print_expr(x, mode)
                    }
                }
                _ => wrap(x, mode),
            };
            format!("{} {} {}", side(a, false), op.sym(), side(b, true))
        }
        Expr::Cmp(op, a, b) => format!("{} {} {}", wrap(a, mode), op.sym(), wrap(b, mode)),
        Expr::Logic(op, Form::Call, a, b) => {
            format!("{}({}, {})", op.spelling(Form::Call), print_expr(a, mode), print_expr(b, mode))
        }
        Expr::Logic(op, form, a, b) => format!("{} {} {}", wrap(a, mode), op.spelling(*form), wrap(b, mode)),
        Expr::Tern(c, a, b) => format!("{} ? {} : {}", wrap(c, mode), wrap(a, mode), wrap(b, mode)),
        Expr::Call(n, args) => {
            let args: Vec<String> = args.iter().map(|a| print_expr(a, mode)).collect();
            format!("{n}({})", args.join(", "))
        }
    }
}

fn print_cond(c: &Expr, mode: Parens) -> String {
    match c {
        Expr::Tern(..) => format!("({})", print_expr(c, mode)),
        _ => print_expr(c, mode),
    }
}

fn print_stmts(list: &[Stmt], indent: usize, mode: Parens, out: &mut Vec<String>) {
    let pad = "  ".repeat(indent);
    for s in list {
        match s {
            Stmt::Decl { mutable, name, t, annot, e } => {
                let kw = if *mutable { "let" } else { "val" };
                let annot = if *annot { format!(": {}", t.name()) } else { String::new() };
                out.push(format!("{pad}{kw} {name}{annot} = {};", print_expr(e, mode)));
            }
            Stmt::Assign { name, e } => out.push(format!("{pad}{name} = {};", print_expr(e, mode))),
            Stmt::If { c, then, els } => {
                out.push(format!("{pad}if {} then", print_cond(c, mode)));
                print_stmts(then, indent + 1, mode, out);
                if let Some(els) = els {
                    out.push(format!("{pad}else"));
                    print_stmts(els, indent + 1, mode, out);
                }
                out.push(format!("{pad}fi"));
            }
            Stmt::Guard { c, e } => out.push(format!(
                "{pad}if {} then return {}; fi",
                print_cond(c, mode),
                print_expr(e, mode)
            )),
        }
    }
}

pub fn print_program(p: &Program, mode: Parens, header: &[String]) -> String {
    let mut out: Vec<String> = header.iter().map(|h| format!("// {h}")).collect();
    for f in &p.fns {
        let params: Vec<String> = f.params.iter().map(|(n, t)| format!("{} {n}", t.name())).collect();
        let public = if f.name == "main" { "pub " } else { "" };
        out.push(format!("{public}fnc {}({}): {} {{", f.name, params.join(", "), f.ret.name()));
        print_stmts(&f.body, 1, mode, &mut out);
        out.push(format!("  return {};", print_expr(&f.result, mode)));
        out.push("}".into());
    }
    out.join("\n") + "\n"
}

/// The same program made self-checking for backends that report only a
/// process exit status: the generated `main` becomes `fuzz_main`, and a new
/// `main` returns 42 when the oracle's value comes back, 43 when another
/// value does. For an expected trap it returns 43 if `fuzz_main` returns at
/// all. Any other exit status or signal is an abnormal termination.
pub fn print_self_checking(p: &Program, mode: Parens, expected: &Outcome) -> Option<String> {
    let mut p = p.clone();
    p.fns.last_mut()?.name = "fuzz_main".into();
    let check = match expected {
        Outcome::Value(v) => {
            let lit = if *v >= 0 {
                v.to_string()
            } else if *v == i64::MIN {
                "(-9223372036854775807 - 1)".into()
            } else {
                format!("(-{})", v.unsigned_abs())
            };
            format!("(fuzz_main() == {lit}) ? 42 : 43")
        }
        Outcome::Trap(_) => "(fuzz_main() != 0) ? 43 : 43".into(),
        Outcome::Unbounded => return None,
    };
    let mut src = print_program(&p, mode, &[]);
    src.push_str(&format!("pub fnc main(): int {{\n  return {check};\n}}\n"));
    Some(src)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lit(v: i64) -> Expr {
        Expr::Lit(v)
    }
    fn bin(op: Arith, a: Expr, b: Expr) -> Expr {
        Expr::Bin(op, Box::new(a), Box::new(b))
    }
    fn main_returning(e: Expr) -> Program {
        Program {
            fns: vec![Func { name: "main".into(), params: vec![], ret: Ty::Int, recursive: false, body: vec![], result: e }],
        }
    }

    #[test]
    fn traps_on_checked_overflow_and_nowhere_else() {
        assert!(matches!(evaluate(&main_returning(bin(Arith::Add, lit(i64::MAX), lit(1)))), Outcome::Trap(_)));
        assert_eq!(evaluate(&main_returning(bin(Arith::Mul, lit(3037000499), lit(3037000499)))), Outcome::Value(9223372030926249001));
        assert!(matches!(evaluate(&main_returning(bin(Arith::Mul, lit(3037000500), lit(3037000500)))), Outcome::Trap(_)));
        let min = bin(Arith::Sub, Expr::Neg(Box::new(lit(i64::MAX))), lit(1));
        assert_eq!(evaluate(&main_returning(min.clone())), Outcome::Value(i64::MIN));
        assert!(matches!(evaluate(&main_returning(Expr::Neg(Box::new(min)))), Outcome::Trap(_)));
    }

    #[test]
    fn ternary_evaluates_only_the_chosen_arm() {
        let e = Expr::Tern(Box::new(Expr::Bool(true)), Box::new(lit(42)), Box::new(bin(Arith::Add, lit(i64::MAX), lit(1))));
        assert_eq!(evaluate(&main_returning(e)), Outcome::Value(42));
    }

    #[test]
    fn and_or_stop_at_the_deciding_operand_and_xor_evaluates_both() {
        let (t, f) = (Expr::Bool(true), Expr::Bool(false));
        let trap = Expr::Cmp(Cmp::Gt, Box::new(bin(Arith::Add, lit(i64::MAX), lit(1))), Box::new(lit(0)));
        for form in [Form::Punct, Form::Word, Form::Call] {
            // None is a trap.
            let run = |op, a: &Expr, b: &Expr| {
                let c = Expr::Logic(op, form, Box::new(a.clone()), Box::new(b.clone()));
                match evaluate(&main_returning(Expr::Tern(Box::new(c), Box::new(lit(1)), Box::new(lit(0))))) {
                    Outcome::Value(v) => Some(v == 1),
                    _ => None,
                }
            };
            for (a, b) in [(false, false), (false, true), (true, false), (true, true)] {
                let (x, y) = (Expr::Bool(a), Expr::Bool(b));
                assert_eq!(run(Logic::And, &x, &y), Some(a && b));
                assert_eq!(run(Logic::Or, &x, &y), Some(a || b));
                assert_eq!(run(Logic::Xor, &x, &y), Some(a != b));
            }
            assert_eq!([run(Logic::And, &f, &trap), run(Logic::And, &t, &trap), run(Logic::And, &trap, &f)], [Some(false), None, None]);
            assert_eq!([run(Logic::Or, &t, &trap), run(Logic::Or, &f, &trap), run(Logic::Or, &trap, &t)], [Some(true), None, None]);
            assert_eq!([run(Logic::Xor, &t, &trap), run(Logic::Xor, &f, &trap)], [None, None]);
        }
    }

    #[test]
    fn boolean_operators_print_in_each_spelling() {
        let v = |n: &str| Expr::Var(n.into());
        let l = |op, form, a, b| Expr::Logic(op, form, Box::new(a), Box::new(b));
        let p = |e: Expr| print_expr(&e, Parens::Arith);
        assert_eq!(p(l(Logic::Or, Form::Punct, l(Logic::And, Form::Punct, v("a"), v("b")), v("c"))), "(a && b) || c");
        assert_eq!(
            p(l(Logic::Xor, Form::Word, l(Logic::And, Form::Word, v("a"), v("b")), l(Logic::Or, Form::Call, v("c"), v("d")))),
            "(a and b) xor Or(c, d)"
        );
        assert_eq!(p(l(Logic::Xor, Form::Call, l(Logic::Xor, Form::Punct, v("a"), v("b")), v("c"))), "Xor(a ^^ b, c)");
        assert_eq!(p(Expr::Not(Box::new(l(Logic::And, Form::Call, v("a"), v("b"))))), "!And(a, b)");
    }

    #[test]
    fn arith_parens_keep_meaning() {
        let m = Parens::Arith;
        assert_eq!(print_expr(&bin(Arith::Sub, lit(1), bin(Arith::Sub, lit(2), lit(3))), m), "1 - (2 - 3)");
        assert_eq!(print_expr(&bin(Arith::Sub, bin(Arith::Sub, lit(1), lit(2)), lit(3)), m), "1 - 2 - 3");
        assert_eq!(print_expr(&bin(Arith::Mul, bin(Arith::Add, lit(1), lit(2)), lit(3)), m), "(1 + 2) * 3");
        assert_eq!(print_expr(&bin(Arith::Add, lit(1), bin(Arith::Mul, lit(2), lit(3))), m), "1 + 2 * 3");
        assert_eq!(print_expr(&bin(Arith::Add, lit(1), Expr::Neg(Box::new(lit(2)))), m), "1 + (-2)");
        assert_eq!(print_expr(&bin(Arith::Add, bin(Arith::Add, lit(1), lit(2)), lit(3)), Parens::Full), "(1 + 2) + 3");
    }

    #[test]
    fn self_checking_wrapper() {
        let p = main_returning(bin(Arith::Sub, lit(0), lit(5)));
        let src = print_self_checking(&p, Parens::Arith, &evaluate(&p)).unwrap();
        assert_eq!(src, "fnc fuzz_main(): int {\n  return 0 - 5;\n}\npub fnc main(): int {\n  return (fuzz_main() == (-5)) ? 42 : 43;\n}\n");
        let min = print_self_checking(&p, Parens::Arith, &Outcome::Value(i64::MIN)).unwrap();
        assert!(min.contains("(fuzz_main() == (-9223372036854775807 - 1)) ? 42 : 43"));
    }
}
