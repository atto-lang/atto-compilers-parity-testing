//! Strict ordered Z3 replay and actual mutation tests for the aggregate loan model.
use std::{io::Write,process::{Command,Stdio}};
const MODEL: &str = include_str!("borrow-loan-slot-induction-v1.smt2");
fn solve(model: &str) -> Vec<String> {
    let mut child = Command::new("z3").args(["-in","-smt2","-T:10"])
        .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().unwrap();
    child.stdin.take().unwrap().write_all(model.as_bytes()).unwrap();
    let result=child.wait_with_output().unwrap();
    assert!(result.status.success(),"{:?}",result);
    assert!(result.stderr.is_empty(),"{:?}",result.stderr);
    let out:Vec<String>=String::from_utf8(result.stdout).unwrap().lines().map(str::to_owned).collect();
    assert_eq!(out.len(),7);
    assert!(out.iter().all(|x|x=="sat"||x=="unsat"));
    out
}
fn main() {
    assert_eq!(solve(MODEL),vec!["unsat";7]);
    let mutations=[
      ("capacity","(and live (< readers cap) (not writer) (= queued 0))","(and live (not writer) (= queued 0))",1),
      ("writer-exclusion","(and live (< readers cap) (not writer) (= queued 0))","(and live (< readers cap) (= queued 0))",1),
      ("queue","(and live (< readers cap) (not writer) (= queued 0))","(and live (< readers cap) (not writer))",3),
      ("liveness","(and live (< readers cap) (not writer) (= queued 0))","(and (< readers cap) (not writer) (= queued 0))",4),
      ("move-exclusion","(define-fun move-admit () Bool (and live (= readers 0) (not writer)))","(define-fun move-admit () Bool live)",5),
      ("release-underflow","(define-fun read-release () Bool (> readers 0))","(define-fun read-release () Bool true)",6),
    ];
    for (name,old,new,index) in mutations {
        assert_eq!(MODEL.matches(old).count(),1);
        let altered=MODEL.replacen(old,new,1);
        assert_ne!(altered,MODEL);
        let result=solve(&altered);
        let expected: &[&str] = match name {
            "capacity" | "writer-exclusion" => &["unsat","sat","unsat","unsat","unsat","unsat","unsat"],
            "queue" => &["unsat","unsat","unsat","sat","unsat","unsat","unsat"],
            "liveness" => &["unsat","sat","unsat","unsat","sat","unsat","unsat"],
            "move-exclusion" => &["unsat","sat","unsat","unsat","unsat","sat","unsat"],
            "release-underflow" => &["unsat","sat","unsat","unsat","sat","unsat","sat"],
            _ => panic!("unknown mutation"),
        };
        assert_eq!(result,expected,"mutation transcript drift: {name}");
        assert_eq!(result[index],"sat","mutation {name} escaped");
        println!("MUTATION_DETECTED {name} {result:?}");
    }
    println!("BORROW_LOAN_INDUCTION_ABSTRACT_PASS 7 obligations 6 actual mutants");
}
