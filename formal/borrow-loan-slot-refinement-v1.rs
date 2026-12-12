//! Three-slot concrete/reference coupling with real definition mutations.
use std::{io::Write,process::{Command,Stdio}};
const MODEL:&str=include_str!("borrow-loan-slot-refinement-v1.smt2");
fn solve(s:&str)->Vec<String>{
    let mut c=Command::new("z3").args(["-in","-smt2","-T:15"])
        .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().unwrap();
    c.stdin.take().unwrap().write_all(s.as_bytes()).unwrap();
    let r=c.wait_with_output().unwrap();
    assert!(r.status.success() && r.stderr.is_empty(),"{r:?}");
    let v:Vec<String>=String::from_utf8(r.stdout).unwrap().lines().map(str::to_owned).collect();
    assert_eq!(v.len(),12);assert!(v.iter().all(|x|x=="sat"||x=="unsat"));v
}
fn main(){
    assert_eq!(solve(MODEL),["unsat";8].into_iter().chain(["sat";4]).collect::<Vec<_>>());
    let mutations=[
      ("foreign-owner","live index-ok same-owner (distinct","live index-ok (distinct",3),
      ("stale-generation","(= presented (select generations slot))","true",2),
      ("identity-reuse","(+ (select generations slot) 1)","(select generations slot)",4),
      ("queued-writer","live empty (= w 0) (= queued 0)","live empty (= w 0)",6),
      ("writer-exclusion","live empty (= r 0) (= w 0)","live empty (= w 0)",0),
      ("slot-bounds","(and index-ok (= (select kinds slot) 0))","(= (select kinds slot) 0)",7),
    ];
    for (name,old,new,i) in mutations {
      assert_eq!(MODEL.matches(old).count(),1);
      let m=MODEL.replacen(old,new,1);let v=solve(&m);
      assert_eq!(v[i],"sat","undetected mutation {name}: {v:?}");
      println!("REFINEMENT_MUTATION_DETECTED {name} {v:?}");
    }
    println!("BORROW_SLOT_BOUNDED_REFINEMENT_PASS 8 UNSAT 4 SAT 6 MUTANTS");
}
