//! Synthetic supervisor subtree differential driver. HOST_REFERENCE_ONLY.
use sha2::{Digest, Sha256};
use std::{collections::{HashSet, VecDeque, BTreeMap}, fs, io::Write, path::{Path, PathBuf}, process::{Command, Stdio}};


// Independent set-based oracle: fixed binary tree, root=0.
// Membership is represented as sets here, not the packed implementation.
type State = (std::collections::BTreeSet<u8>, std::collections::BTreeSet<u8>);
fn below(mut node: u8, root: u8) -> bool {
    while node != root && node != 0 { node = (node-1)/2; }
    node == root
}
fn mask(nodes: &std::collections::BTreeSet<u8>) -> u8 {
    nodes.iter().map(|&n| 1u8<<n).fold(0, |a,b| a|b)
}
fn step(old: &State, op: u8, node: u8, stage: u8) -> (u8, State) {
    let (members,fenced)=old;
    if op==1 {
        if !members.contains(&node) { return (0,old.clone()); }
        let mut f=fenced.clone();
        f.extend(members.iter().copied().filter(|&n| below(n,node)));
        return (1,(members.clone(),f));
    }
    if node==0 || members.contains(&node) || !members.contains(&((node-1)/2))
        || fenced.contains(&((node-1)/2)) || stage!=0 {
        return (0,old.clone());
    }
    let mut m=members.clone(); m.insert(node);
    (1,(m,fenced.clone()))
}
fn digest(bytes: &[u8]) -> String { format!("{:x}", Sha256::digest(bytes)) }
fn valid(state: &State) -> bool {
    let (m,f)=state;
    m.contains(&0) && f.is_subset(m)
        && m.iter().all(|&n| n==0 || m.contains(&((n-1)/2)))
        && f.iter().all(|&x| m.iter().all(|&n| !below(n,x) || f.contains(&n)))
}
fn corpus() -> (Vec<u8>,Vec<u8>) {
    let initial: State=(std::collections::BTreeSet::from([0]),std::collections::BTreeSet::new());
    let mut seen=HashSet::from([initial.clone()]);
    let mut pending=VecDeque::from([initial]);
    let (mut data,mut expected)=(Vec::new(),Vec::new());
    let mut count=0;
    while let Some(old)=pending.pop_front() {
        assert!(valid(&old));
        for op in 0..2 { for node in 0..7 { for stage in 0..if op==0 {4} else {1} {
            let (r,new)=step(&old,op,node,stage);
            assert!(valid(&new));
            assert!(r!=0 || old==new);
            assert!(old.0.is_subset(&new.0) && old.1.is_subset(&new.1));
            let m=mask(&new.0); let f=mask(&new.1);
            writeln!(data,"{} {} {op} {node} {stage}",mask(&old.0),mask(&old.1)).unwrap();
            writeln!(expected,"{r} {m} {m} {m} {f}").unwrap();
            count+=1;
            if seen.insert(new.clone()) { pending.push_back(new); }
        }}}
    }
    assert_eq!((seen.len(),count),(221,7735));
    assert_eq!(digest(&data),"8b3faad2cb993e1d3c78fcd971d901a423fc02651b758a4aa2ba8dbb13b956fc");
    assert_eq!(digest(&expected),"728af9d67b3df9a1caea512f09ffac30b30e7d96a4a7a26541fc2531fb6e54f2");
    (data,expected)
}
struct Scratch(PathBuf);
impl Drop for Scratch { fn drop(&mut self) { let _ = fs::remove_dir_all(&self.0); } }
fn run(root: &Path, program: &str, args: &[&str], input: Option<&Path>) -> Vec<u8> {
    let mut cmd = Command::new("timeout");
    cmd.args(["60s",program]).args(args).current_dir(root);
    if let Some(path) = input { cmd.stdin(Stdio::from(fs::File::open(path).unwrap())); }
    else { cmd.stdin(Stdio::null()); }
    let out = cmd.output().unwrap_or_else(|e| panic!("cannot execute {program}: {e}"));
    assert!(out.status.success(),"{program}: {:?}: {}",out.status,String::from_utf8_lossy(&out.stderr));
    assert!(out.stderr.is_empty(),"{program}: unexpected stderr: {}",String::from_utf8_lossy(&out.stderr));
    assert!(out.stdout.len() <= 1_048_576,"oversized output");
    out.stdout
}
fn main() {
    let (data,expected) = corpus();
    if std::env::args().nth(1).as_deref() == Some("--corpus-only") {
        println!("HOST_REFERENCE_ONLY states=221 vectors=7735 input_sha256={} expected_sha256={}",digest(&data),digest(&expected));
        return;
    }
    assert_eq!(std::env::args().count(),1);
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("contracts/supervisor-subtree-reference-v1");
    let dir = std::env::temp_dir().join(format!("atto-subtree-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
    fs::create_dir(&dir).unwrap();
    let scratch = Scratch(dir);
    let td = &scratch.0;
    let (gcc,clang,wasm,input) = (td.join("gcc"),td.join("clang"),td.join("reference.wasm"),td.join("input.txt"));
    fs::write(&input,&data).unwrap();
    let gcc = gcc.to_str().unwrap(); let clang = clang.to_str().unwrap(); let wasm = wasm.to_str().unwrap(); let classes = td.to_str().unwrap();
    run(&root,"gcc",&["-std=c11","-O2","-Wall","-Wextra","-Werror","reference.c","-o",gcc],None);
    run(&root,"clang",&["-std=c11","-O2","-Wall","-Wextra","-Werror","-fsanitize=undefined","-fno-sanitize-recover=all","reference.c","-o",clang],None);
    run(&root,"clang",&["--target=wasm32","-O2","-nostdlib","-Wl,--no-entry","-Wl,--export=transition","reference.c","-o",wasm],None);
    run(&root,"javac",&["-d",classes,"Reference.java"],None);
    let expected = std::str::from_utf8(&expected).unwrap();
    let expected_lines: Vec<_> = expected.lines().collect();
    let mut results = BTreeMap::new();
    for (name,program,prefix) in [
        ("gcc",gcc,vec![]),("clang-ubsan",clang,vec![]),("java","java",vec!["-cp",classes,"Reference"]),
        ("js","node",vec!["reference.mjs","js"]),("wasm","node",vec!["reference.mjs",wasm])
    ] {
        let mut counts = Vec::new();
        for mode in 0..8 {
            let mode_arg = mode.to_string();
            let mut args = prefix.clone(); args.push(&mode_arg);
            let got = run(&root,program,&args,Some(&input));
            let got = std::str::from_utf8(&got).unwrap();
            assert!(got.ends_with('\n'),"missing terminal newline");
            let lines: Vec<_> = got.lines().collect();
            assert_eq!(lines.len(),expected_lines.len(),"output cardinality");
            let wrong = lines.iter().zip(&expected_lines).filter(|(a,b)| a != b).count();
            assert_eq!(wrong,[0,162,588,392,196,414,311,76][mode],"{name} mode {mode}");
            counts.push(wrong);
        }
        results.insert(name,counts);
    }
    println!("{}",serde_json::json!({"scope":"HOST_REFERENCE_ONLY","nodes":7,"states":221,"vectors":7735,"input_sha256":digest(&data),"expected_sha256":digest(expected.as_bytes()),"wasm_sha256":digest(&fs::read(wasm).unwrap()),"mismatches_by_mode":results}));
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn canonical_subtree_corpus() {
        let (input,expected)=corpus();
        assert_eq!(input.iter().filter(|&&b| b==b'\n').count(),7735);
        assert_eq!(expected.iter().filter(|&&b| b==b'\n').count(),7735);
    }
    #[test]
    fn fence_and_rollback_preserve_sibling() {
        let start: State=(std::collections::BTreeSet::from([0,1,2,3]),std::collections::BTreeSet::new());
        let (r,fenced)=step(&start,1,1,0);
        assert_eq!(r,1);
        assert_eq!(mask(&fenced.1),10);
        assert_eq!(step(&fenced,0,4,0),(0,fenced.clone()));
        assert_eq!(step(&fenced,0,5,3),(0,fenced.clone()));
        assert_eq!(step(&fenced,0,5,0).0,1);
    }
}
