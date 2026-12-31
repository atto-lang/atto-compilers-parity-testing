//! Bounded typed source generation for a checked-i64 candidate corpus.
//! Emits candidate cases only; generated source must still be compiled/run
//! independently on each backend. Never reports execution or parity.
use serde::Serialize;

#[derive(Clone, Copy, Debug)]
enum Op {
    Add,
    Sub,
    Mul,
}
impl Op {
    fn text(self) -> &'static str {
        match self {
            Self::Add => "+",
            Self::Sub => "-",
            Self::Mul => "*",
        }
    }
    fn eval(self, a: i64, b: i64) -> Option<i64> {
        match self {
            Self::Add => a.checked_add(b),
            Self::Sub => a.checked_sub(b),
            Self::Mul => a.checked_mul(b),
        }
    }
}

enum IntExpr {
    Literal(i64),
    Binary(Op, Box<IntExpr>, Box<IntExpr>),
    Choose(Box<BoolExpr>, Box<IntExpr>, Box<IntExpr>),
}
enum BoolExpr {
    Equal(Box<IntExpr>, Box<IntExpr>),
}
impl IntExpr {
    fn source(&self) -> String {
        match self {
            Self::Literal(v) => format!("({v})"),
            Self::Binary(op, a, b) => format!("({} {} {})", a.source(), op.text(), b.source()),
            Self::Choose(c, a, b) => format!("({} ? {} : {})", c.source(), a.source(), b.source()),
        }
    }
    fn eval(&self) -> Option<i64> {
        match self {
            Self::Literal(v) => Some(*v),
            Self::Binary(op, a, b) => op.eval(a.eval()?, b.eval()?),
            Self::Choose(c, a, b) => if c.eval()? { a.eval() } else { b.eval() },
        }
    }
}
impl BoolExpr {
    fn source(&self) -> String {
        match self {
            Self::Equal(a, b) => format!("({} eq {})", a.source(), b.source()),
        }
    }
    fn eval(&self) -> Option<bool> {
        match self {
            Self::Equal(a, b) => Some(a.eval()? == b.eval()?),
        }
    }
}

#[derive(Serialize)]
struct Case {
    id: String,
    source: String,
    expected_value: i64,
    expected_exit: i32,
    status: &'static str,
}

const VALUES: [i64; 5] = [-3, -1, 0, 1, 3];

fn expr(op: Op, a: i64, b: i64, guard: i64) -> IntExpr {
    let lit = |v| Box::new(IntExpr::Literal(v));
    IntExpr::Choose(
        Box::new(BoolExpr::Equal(lit(a), lit(guard))),
        Box::new(IntExpr::Binary(op, lit(a), lit(b))),
        lit(42),
    )
}


// Use individually representable operands rather than a signed-minimum literal.
const OVERFLOW_OPERANDS: [(Op, i64, i64); 3] = [
    (Op::Add, i64::MAX, 1),
    (Op::Sub, -i64::MAX, 2),
    (Op::Mul, i64::MAX, 2),
];

fn guarded_overflow(
    op: Op,
    a: i64,
    b: i64,
    safe_on_true: bool,
    guard_true: bool,
    safe: i64,
) -> IntExpr {
    let lit = |v| Box::new(IntExpr::Literal(v));
    let dangerous = Box::new(IntExpr::Binary(op, lit(a), lit(b)));
    let (yes, no) = if safe_on_true {
        (lit(safe), dangerous)
    } else {
        (dangerous, lit(safe))
    };
    IntExpr::Choose(
        Box::new(BoolExpr::Equal(lit(0), lit(if guard_true { 0 } else { 1 }))),
        yes,
        no,
    )
}

fn append_lazy_overflow_candidates(cases: &mut Vec<Case>) {
    for (op, a, b) in OVERFLOW_OPERANDS {
        for safe_on_true in [false, true] {
            for safe in [0, 42] {
                let expr = guarded_overflow(op, a, b, safe_on_true, safe_on_true, safe);
                let expected = expr.eval().expect("overflow branch is unselected");
                let source = format!(
                    "// oreslang:checked-i64-v1\npub fnc candidate(): int {{ return {}; }}\npub fnc main(): int {{ return candidate() eq ({expected}) ? 0 : 1; }}\n",
                    expr.source()
                );
                cases.push(Case {
                    id: format!("typed-{:03}", cases.len()),
                    source,
                    expected_value: expected,
                    expected_exit: 0,
                    status: "NOT_EXECUTED",
                });
            }
        }
    }
}

fn corpus() -> Vec<Case> {
    let mut cases = Vec::new();
    for op in [Op::Add, Op::Sub, Op::Mul] {
        for a in VALUES {
            for b in VALUES {
                for guard in [a, a + 1] {
                    let expr = expr(op, a, b, guard);
                    let expected = expr.eval().expect("small bounded operands");
                    let source = format!(
                        "// oreslang:checked-i64-v1\npub fnc candidate(): int {{ return {}; }}\npub fnc main(): int {{ return candidate() eq ({expected}) ? 0 : 1; }}\n",
                        expr.source()
                    );
                    cases.push(Case {
                        id: format!("typed-{:03}", cases.len()),
                        source,
                        expected_value: expected,
                        expected_exit: 0,
                        status: "NOT_EXECUTED",
                    });
                }
            }
        }
    }
    append_lazy_overflow_candidates(&mut cases);
    cases
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    use std::io::Write;
    let mut out = std::io::stdout().lock();
    for case in corpus() {
        serde_json::to_writer(&mut out, &case)?;
        writeln!(out)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeSet;

    #[test]
    fn typed_ast_agrees_with_independent_widened_arithmetic() {
        for op in [Op::Add, Op::Sub, Op::Mul] {
            for a in VALUES {
                for b in VALUES {
                    for guard in [a, a + 1] {
                        let (x, y) = (i128::from(a), i128::from(b));
                        let widened = match op {
                            Op::Add => x + y,
                            Op::Sub => x - y,
                            Op::Mul => x * y,
                        };
                        let want = if a == guard { i64::try_from(widened).unwrap() } else { 42 };
                        assert_eq!(expr(op, a, b, guard).eval(), Some(want));
                    }
                }
            }
        }
    }

    #[test]
    fn candidate_corpus_is_deterministic_unique_and_never_certified() {
        let first = corpus();
        assert_eq!(first.len(), 162);
        assert_eq!(first.iter().map(|c| &c.id).collect::<BTreeSet<_>>().len(), first.len());
        assert_eq!(first.iter().map(|c| &c.source).collect::<BTreeSet<_>>().len(), first.len());
        assert_eq!(serde_json::to_vec(&first).unwrap(), serde_json::to_vec(&corpus()).unwrap());
        assert!(first.iter().all(|c| c.status == "NOT_EXECUTED"));
    }

    #[test]
    fn lazy_overflow_candidates_cover_both_branch_directions() {
        let cases = corpus();
        let boundary = &cases[150..];
        assert_eq!(boundary.len(), 12);
        let mut index = 0;
        for (op, a, b) in OVERFLOW_OPERANDS {
            let (x, y) = (i128::from(a), i128::from(b));
            let wide = match op {
                Op::Add => x + y,
                Op::Sub => x - y,
                Op::Mul => x * y,
            };
            assert!(i64::try_from(wide).is_err());
            for safe_on_true in [false, true] {
                for safe in [0, 42] {
                    let skipped = guarded_overflow(op, a, b, safe_on_true, safe_on_true, safe);
                    let selected = guarded_overflow(op, a, b, safe_on_true, !safe_on_true, safe);
                    assert_eq!(skipped.eval(), Some(safe));
                    assert_eq!(selected.eval(), None);
                    let c = &boundary[index];
                    assert_eq!(c.expected_value, safe);
                    assert_eq!(c.expected_exit, 0);
                    assert_eq!(c.status, "NOT_EXECUTED");
                    assert!(c.source.contains(&format!("return {};", skipped.source())));
                    index += 1;
                }
            }
        }
        assert_eq!(index, boundary.len());
        println!("LAZY_OVERFLOW_CANDIDATES_PASS candidates={index} selected_fault_controls={index}");
    }

    #[test]
    fn dead_branch_overflow_is_not_eagerly_evaluated() {
        let make = |guard| IntExpr::Choose(
            Box::new(BoolExpr::Equal(
                Box::new(IntExpr::Literal(0)),
                Box::new(IntExpr::Literal(guard)),
            )),
            Box::new(IntExpr::Binary(
                Op::Add,
                Box::new(IntExpr::Literal(i64::MAX)),
                Box::new(IntExpr::Literal(1)),
            )),
            Box::new(IntExpr::Literal(42)),
        );
        assert_eq!(make(0).eval(), None);
        assert_eq!(make(1).eval(), Some(42));
    }
}
