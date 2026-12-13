use std::{io::Write,process::{Command,Stdio}};
const MODEL:&str=include_str!("borrow-generation-exhaustion-v1.smt2");
fn solve(s:&str)->Vec<String>{
    let mut c=Command::new("z3").args(["-in","-smt2","-T:15"]).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().unwrap();
    c.stdin.take().unwrap().write_all(s.as_bytes()).unwrap();
    let r=c.wait_with_output().unwrap();
    assert!(r.status.success() && r.stderr.is_empty(),"{r:?}");
    let v:Vec<String>=String::from_utf8(r.stdout).unwrap().lines().map(str::to_owned).collect();
    assert_eq!(v.len(),11);assert!(v.iter().all(|x|x=="sat"||x=="unsat"));v
}
fn main(){
    assert_eq!(solve(MODEL),["unsat";7].into_iter().chain(["sat";4]).collect::<Vec<_>>());
    let mutations=[
      ("wrap","(bvult generation ceiling)","true",1),
      ("no-retirement","(and clear (= generation ceiling))","false",3),
      ("foreign-release","occupied same-owner (= generation presented)","occupied (= generation presented)",4),
      ("stale-release","same-owner (= generation presented)","same-owner true",4),
      ("overwrite","acquire (not occupied) (not retired)","acquire (not retired)",5),
      ("cancel-leak","(and cancel occupied)","false",6),
    ];
    for (name,old,new,i) in mutations {
      assert_eq!(MODEL.matches(old).count(),1);
      let v=solve(&MODEL.replacen(old,new,1));
      assert_eq!(v[i],"sat","undetected mutation {name}: {v:?}");
      println!("GENERATION_MUTATION_DETECTED {name} {v:?}");
    }
    println!("BORROW_GENERATION_EXHAUSTION_PASS 7 UNSAT 4 SAT 6 MUTANTS");
}
