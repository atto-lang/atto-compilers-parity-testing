//! Generate byte-identical guest inputs from the pinned shared source. Host generator only.
use std::{env, fs, path::Path, process::Command};
const CASES: &str = include_str!("cases.tsv");
const SOURCE_BLOB: &str = "a5373903f6752c40b0e667a46a4654342bca5142";
fn rows() -> Vec<(&'static str, bool)> {
    let result: Vec<_> = CASES.lines().map(|line| {
        let (expr, value) = line.split_once('\t').expect("TSV");
        assert!(!expr.is_empty() && !expr.contains(';'));
        (expr, match value { "true" => true, "false" => false, _ => panic!("bad expectation") })
    }).collect();
    assert_eq!(result.len(), 32);
    result
}
fn program(shared: &str, flip: bool) -> String {
    let mut out = format!("{shared}\npub fnc main(): int {{\n");
    for (i, (call, expected)) in rows().into_iter().enumerate() {
        let wanted = if i == 0 && flip { !expected } else { expected };
        let cond = if wanted { format!("!({call})") } else { call.to_owned() };
        out.push_str(&format!("  if {cond} then return {}; fi\n", i + 1));
    }
    out.push_str("  return 42;\n}\n");
    out
}
fn main() {
    let args: Vec<_> = env::args_os().collect();
    assert_eq!(args.len(), 3, "usage: generate SHARED_SOURCE FRESH_OUTPUT_DIR");
    let source = Path::new(&args[1]);
    let dir = Path::new(&args[2]);
    let hash = Command::new("git").arg("hash-object").arg("--").arg(source).output().expect("git");
    assert!(hash.status.success());
    assert_eq!(String::from_utf8(hash.stdout).unwrap().trim(), SOURCE_BLOB);
    let shared = fs::read_to_string(source).expect("shared UTF-8");
    fs::create_dir(dir).expect("fresh output directory");
    fs::write(dir.join("positive.atto"), program(&shared,false)).unwrap();
    fs::write(dir.join("changed.atto"), program(&shared,true)).unwrap();
    fs::write(dir.join("invalid.atto"), format!("{shared}\npub fnc main(): int {{ if range_fits(1,true,0) then return 1; fi return 0; }}\n")).unwrap();
}
#[test]
fn corpus_distinct_and_control_changes_only_first_expectation() {
    let data = rows();
    let unique: std::collections::BTreeSet<_> = data.iter().map(|x|x.0).collect();
    assert_eq!(unique.len(), data.len());
    let a = program("",false); let b = program("",true);
    assert_eq!(a.lines().zip(b.lines()).filter(|(x,y)|x!=y).count(),1);
    assert_eq!(a.lines().count(),b.lines().count());
    assert!(a.ends_with("  return 42;\n}\n"));
}
