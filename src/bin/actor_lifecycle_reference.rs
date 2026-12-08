//! Synthetic lifecycle differential driver. HOST_REFERENCE_ONLY.
use sha2::{Digest, Sha256};
use std::{collections::{HashSet, VecDeque, BTreeMap}, fs, io::Write, path::{Path, PathBuf}, process::{Command, Stdio}};

type State = [u8; 4];
fn step(old: State, op: u8, ticket: u8, slot: u8) -> (u8, State) {
    let [p,g,i,l] = old;
    let b = 1u8 << slot;
    if ticket != g { return (0, old); }
    match op {
        0 if p == 0 && i & b == 0 => (1, [p,g,i|b,l|b]),
        1 | 5 if p != 2 && l & b != 0 => (if op==5 && p==0 {2} else {1}, [p,g,i,l&!b]),
        2 if p == 0 => (1,[1,g,i,l]),
        3 if p == 1 && l == 0 => (1,[2,g,i,l]),
        4 if p == 2 && g < 3 => (1,[0,g+1,0,0]),
        _ => (0,old),
    }
}
fn digest(bytes: &[u8]) -> String { format!("{:x}", Sha256::digest(bytes)) }
fn corpus() -> (Vec<u8>, Vec<u8>) {
    let initial = [0,0,0,0];
    let mut seen = HashSet::from([initial]);
    let mut pending = VecDeque::from([initial]);
    let (mut data, mut expected) = (Vec::new(), Vec::new());
    let mut count = 0;
    while let Some(old) = pending.pop_front() {
        let [p,g,i,l] = old;
        for op in 0..6 { for ticket in 0..4 { for slot in 0..2 {
            let (r,new) = step(old,op,ticket,slot);
            let [q,h,j,m] = new;
            assert!(m & !j == 0 && (q != 2 || m == 0));
            assert!(r != 0 || old == new);
            assert!(ticket == g || r == 0);
            assert!(h == g || (p == 2 && q == 0 && h == g+1));
            assert!(r != 2 || (p == 0 && op == 5 && l & (1<<slot) != 0));
            assert!(q != 2 || p == 2 || (p == 1 && l == 0));
            assert!(h != g || j & i == i);
            writeln!(data,"{p} {g} {i} {l} {op} {ticket} {slot}").unwrap();
            let word = (u16::from(r)<<8)|(u16::from(q)<<6)|(u16::from(h)<<4)|(u16::from(j)<<2)|u16::from(m);
            writeln!(expected,"{word}").unwrap();
            count += 1;
            if seen.insert(new) { pending.push_back(new); }
        }}}
    }
    assert_eq!((seen.len(),count),(88,4224));
    assert_eq!(digest(&data),"6fad95ff983d04a9c0b4cc095a19bf445b272366ca058f81721d68ffb1119631");
    assert_eq!(digest(&expected),"aa0808c744310b39f3b96ed5ff3dec1960d9ac125260ab557b82af66e47f69b1");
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
        println!("HOST_REFERENCE_ONLY states=88 vectors=4224 input_sha256={} expected_sha256={}",digest(&data),digest(&expected));
        return;
    }
    assert_eq!(std::env::args().count(),1);
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("contracts/actor-lifecycle-reference-v1");
    let dir = std::env::temp_dir().join(format!("atto-lifecycle-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
    fs::create_dir(&dir).unwrap();
    let scratch = Scratch(dir);
    let td = &scratch.0;
    let (gcc,clang,wasm,input) = (td.join("gcc"),td.join("clang"),td.join("lifecycle.wasm"),td.join("input.txt"));
    fs::write(&input,&data).unwrap();
    let gcc = gcc.to_str().unwrap(); let clang = clang.to_str().unwrap(); let wasm = wasm.to_str().unwrap(); let classes = td.to_str().unwrap();
    run(&root,"gcc",&["-std=c11","-O2","-Wall","-Wextra","-Werror","lifecycle.c","-o",gcc],None);
    run(&root,"clang",&["-std=c11","-O2","-Wall","-Wextra","-Werror","-fsanitize=undefined","-fno-sanitize-recover=all","lifecycle.c","-o",clang],None);
    run(&root,"clang",&["--target=wasm32","-O2","-nostdlib","-Wl,--no-entry","-Wl,--export=transition","lifecycle.c","-o",wasm],None);
    run(&root,"javac",&["-d",classes,"Lifecycle.java"],None);
    let expected = std::str::from_utf8(&expected).unwrap();
    let expected_lines: Vec<_> = expected.lines().collect();
    let mut results = BTreeMap::new();
    for (name,program,prefix) in [
        ("gcc",gcc,vec![]),("clang-ubsan",clang,vec![]),("java","java",vec!["-cp",classes,"Lifecycle"]),
        ("js","node",vec!["lifecycle.mjs","js"]),("wasm","node",vec!["lifecycle.mjs",wasm])
    ] {
        let mut counts = Vec::new();
        for mode in 0..6 {
            let mode_arg = mode.to_string();
            let mut args = prefix.clone(); args.push(&mode_arg);
            let got = run(&root,program,&args,Some(&input));
            let got = std::str::from_utf8(&got).unwrap();
            assert!(got.ends_with('\n'),"missing terminal newline");
            let lines: Vec<_> = got.lines().collect();
            assert_eq!(lines.len(),expected_lines.len(),"output cardinality");
            let wrong = lines.iter().zip(&expected_lines).filter(|(a,b)| a != b).count();
            assert_eq!(wrong,[0,40,288,24,24,8][mode],"{name} mode {mode}");
            counts.push(wrong);
        }
        results.insert(name,counts);
    }
    println!("{}",serde_json::json!({"scope":"HOST_REFERENCE_ONLY","states":88,"vectors":4224,"input_sha256":digest(&data),"expected_sha256":digest(expected.as_bytes()),"wasm_sha256":digest(&fs::read(wasm).unwrap()),"mismatches_by_mode":results}));
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exact_corpus_and_output_identity() {
        let (input, expected) = corpus();
        assert_eq!(input.iter().filter(|&&b| b == b'\n').count(), 4224);
        assert_eq!(expected.iter().filter(|&&b| b == b'\n').count(), 4224);
    }
    #[test]
    fn retired_pin_settles_without_publication_and_stale_ticket_is_inert() {
        let (r, state) = step([1,1,1,1],5,1,0);
        assert_eq!((r,state),(1,[1,1,1,0]));
        assert_eq!(step(state,0,0,1),(0,state));
        assert_eq!(step(state,3,1,0),(1,[2,1,1,0]));
    }
}
