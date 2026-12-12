use std::{io::Write,process::{Command,Stdio}};
const MODEL:&str=include_str!("borrow-suspend-retire-v1.smt2");
fn solve(s:&str)->Vec<String>{
 let mut c=Command::new("z3").args(["-in","-smt2","-T:15"]).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().unwrap();
 c.stdin.take().unwrap().write_all(s.as_bytes()).unwrap();
 let r=c.wait_with_output().unwrap();assert!(r.status.success()&&r.stderr.is_empty(),"{r:?}");
 let v:Vec<String>=String::from_utf8(r.stdout).unwrap().lines().map(str::to_owned).collect();
 assert_eq!(v.len(),13);assert!(v.iter().all(|x|x=="sat"||x=="unsat"));v
}
fn main(){
 assert_eq!(solve(MODEL),["unsat";8].into_iter().chain(["sat";5]).collect::<Vec<_>>());
 let mutations=[
 ("live-loan","(not cancel-pending) (= loans 0) (not guard)","(not cancel-pending) (not guard)",1),
 ("live-guard","(not cancel-pending) (= loans 0) (not guard)","(not cancel-pending) (= loans 0)",2),
 ("stale-ticket","(= phase 1) same-ticket (not cancel-pending)","(= phase 1) (not cancel-pending)",3),
 ("early-unlock","(and guard (not cleanup))","(and guard (not cleanup) (not request))",4),
 ("early-cleanup","(= op 3) (= phase 2) physical-retired","(= op 3) (= phase 2)",5),
 ("early-reclaim","(= op 4) (= phase 3) physical-retired owner-live","(= op 4) physical-retired owner-live",6),
 ("cancel-resume","(= phase 1) same-ticket (not cancel-pending)","(or (= phase 1) (= phase 2)) same-ticket",7)
 ];
 for(name,old,new,i)in mutations{assert_eq!(MODEL.matches(old).count(),1);let v=solve(&MODEL.replacen(old,new,1));assert_eq!(v[i],"sat","undetected {name}: {v:?}");println!("SUSPEND_MUTATION_DETECTED {name} {v:?}");}
 println!("BORROW_SUSPEND_RETIRE_PASS 8 UNSAT 5 SAT 7 MUTANTS");
}
