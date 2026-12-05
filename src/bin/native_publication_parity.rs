//! Exact-source, test-only native publication adapter. No production changes retained.
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::{collections::BTreeMap, env, fs, io, path::{Path, PathBuf}, process::{Command, Output}, sync::atomic::{AtomicU64, Ordering}};

type R<T> = Result<T, Box<dyn std::error::Error>>;
const MARKER: &str = "SHARED_NATIVE_PUBLICATION_PASS permutations=6 rollback=pass guests=42/43";
const BASE: &str = "fixtures/native-incremental-publication";
static NEXT: AtomicU64 = AtomicU64::new(0);
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Fixture {
    version: u32,
    declarations: [String;3],
    edit: [String;3],
    invalid: String,
    initial_result: i64,
    edited_result: i64,
}
fn fail<T>(msg: impl Into<String>) -> R<T> { Err(io::Error::new(io::ErrorKind::InvalidData,msg.into()).into()) }
fn checked(out: Output, context: &str) -> R<String> {
    if !out.status.success() {
        return fail(format!("{context}: {:?}\n{}\n{}",out.status,String::from_utf8_lossy(&out.stdout),String::from_utf8_lossy(&out.stderr)));
    }
    Ok(String::from_utf8(out.stdout)?)
}
fn git(root: &Path, args: &[&str]) -> R<String> {
    Ok(checked(Command::new("git").arg("-C").arg(root).args(args).output()?,"git")?.trim().to_owned())
}
fn clean(root: &Path, head: &str) -> R<()> {
    if git(root,&["rev-parse","HEAD"])? != head || !git(root,&["status","--porcelain","--untracked-files=all"])?.is_empty() {
        return fail("exact clean checkout required");
    }
    Ok(())
}
struct Scratch(PathBuf);
impl Scratch {
    fn new() -> R<Self> {
        for _ in 0..64 {
            let p=env::temp_dir().join(format!("atto-native-parity-{}-{}",std::process::id(),NEXT.fetch_add(1,Ordering::Relaxed)));
            let mut b=fs::DirBuilder::new();
            #[cfg(unix)] { use std::os::unix::fs::DirBuilderExt; b.mode(0o700); }
            match b.create(&p) {
                Ok(())=>return Ok(Self(p)),
                Err(e) if e.kind()==io::ErrorKind::AlreadyExists=>continue,
                Err(e)=>return Err(e.into()),
            }
        }
        fail("cannot create private scratch directory")
    }
}
impl Drop for Scratch {fn drop(&mut self){let _=fs::remove_dir_all(&self.0);}}
fn render(template: &str, values: &BTreeMap<&str,String>) -> R<String> {
    let mut out=String::new();
    let mut pieces=template.split("@@");
    while let Some(prefix)=pieces.next() {
        out.push_str(prefix);
        if let Some(name)=pieces.next(){
            out.push_str(values.get(name).ok_or_else(||io::Error::new(io::ErrorKind::InvalidData,format!("unknown template token {name}")))?);
        }
    }
    Ok(out)
}
fn rust_anchor(source: &str) -> R<usize> {
    // Admit exactly one of the historical and rustfmt-normalized anchors.
    let mut positions=Vec::new();
    for anchor in ["\nmod tests{\n    use super::*;","\nmod tests {\n    use super::*;"] {
        positions.extend(source.match_indices(anchor).map(|(i,s)|i+s.len()));
    }
    if positions.len()!=1{return fail("missing or ambiguous Rust test adapter anchor");}
    Ok(positions[0])
}
fn require_marker(output: &str, rust: bool) -> R<()> {
    if !output.lines().any(|line|line==MARKER) || (rust && !output.lines().any(|line|line.starts_with("test result: ok. 1 passed; 0 failed;"))) {
        return fail("native test did not execute exactly once");
    }
    Ok(())
}
fn run() -> R<()> {
    let args:Vec<_>=env::args().skip(1).collect();
    if !(3..=4).contains(&args.len()) {return fail("usage: native_publication_parity BACKEND CHECKOUT SHA [scalar|named|boolean]");}
    let backend=args[0].as_str();
    let root=fs::canonicalize(&args[1])?;
    let head=&args[2];
    let case=args.get(3).map(String::as_str).unwrap_or("scalar");
    let file=match case {"scalar"=>"fixture.json","named"=>"fixture-named.json","boolean"=>"fixture-boolean.json",_=>return fail("unknown fixture")};
    let fixture:Fixture=serde_json::from_slice(&fs::read(Path::new(env!("CARGO_MANIFEST_DIR")).join(BASE).join(file))?)?;
    if fixture.version!=1 || (fixture.initial_result,fixture.edited_result)!=(42,43) {return fail("unexpected fixture contract");}
    // The pinned fixtures are printable ASCII. That makes JSON string escaping
    // identical for both generated Rust and C++ literals.
    if fixture.declarations.iter().chain(fixture.edit.iter()).chain(std::iter::once(&fixture.invalid))
        .any(|s|s.is_empty()||!s.bytes().all(|b|(0x20..=0x7e).contains(&b))) {return fail("fixture is not printable ASCII");}
    clean(&root,head)?;
    println!("PARITY_CASE {case}");
    println!("PARITY_SOURCE {backend} {head} {}",git(&root,&["rev-parse","HEAD^{tree}"])?);
    let a=fixture.declarations.join(" ");
    let b=fixture.edit.join(" ");
    let perms=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]].map(|p|p.map(|i|fixture.declarations[i].as_str()).join(" "));
    for (label,value) in [("initial",&a),("edited",&b),("invalid",&fixture.invalid)] {
        println!("PARITY_FIXTURE {label} {:x}",Sha256::digest(value.as_bytes()));
    }
    for (i,value) in perms.iter().enumerate(){println!("PARITY_FIXTURE perm{i} {:x}",Sha256::digest(value.as_bytes()));}
    let mut values=BTreeMap::from([
        ("A",serde_json::to_string(&a)?),("B",serde_json::to_string(&b)?),
        ("INVALID",serde_json::to_string(&fixture.invalid)?),
        ("PERMS",perms.iter().map(serde_json::to_string).collect::<Result<Vec<_>,_>>()?.join(",")),
    ]);
    let scratch=Scratch::new()?;
    let result=match backend {
        "forge"=>{
            let old=fs::read_to_string(root.join("tests/linked_object_session.cpp"))?;
            let anchors:Vec<_>=old.match_indices("\nint main(){").collect();
            if anchors.len()!=1{return fail("missing or ambiguous Forge harness anchor");}
            let path=scratch.0.join("shared.cpp");
            fs::write(&path,format!("{}\n{}\n",&old[..anchors[0].0],render(FORGE,&values)?))?;
            let exe=scratch.0.join("shared");
            checked(Command::new(env::var_os("CXX").unwrap_or_else(||"g++".into())).current_dir(&root)
                .args(["-std=c++20","-O2","-I.","compiler/call_native.cpp"]).arg(&path).arg("-o").arg(&exe).output()?,"Forge build")?;
            let out=checked(Command::new(exe).current_dir(&root).output()?,"Forge guest")?;
            print!("{out}");
            require_marker(&out,false)
        }
        "llvm"|"cranelift"=>{
            let llvm=backend=="llvm";
            let path=root.join(if llvm{"src/incremental_objects.rs"}else{"src/linked_aot_objects.rs"});
            let original=fs::read(&path)?;
            let mut modified=String::from_utf8(original.clone())?;
            let anchor=rust_anchor(&modified)?;
            if modified.contains("fn shared_native_publication_parity("){return fail("adapter test name already present");}
            values.extend([
                ("SESSION",if llvm{"NativeObjectSession::new(&clang()).unwrap()"}else{"LinkedObjectSession::default()"}.into()),
                ("N",if llvm{"4"}else{"3"}.into()),("N_MINUS",if llvm{"3"}else{"2"}.into()),
                ("EXEC42",if llvm{"assert_eq!(run(&x.executable),42);"}else{"run(x,42,0);"}.into()),
                ("EXEC43",if llvm{"assert_eq!(run(&x.executable),43);"}else{"run(x,43,0);"}.into()),
                ("EQUAL",if llvm{""}else{"assert_eq!(cold.objects,accepted.objects);"}.into()),
            ]);
            modified.insert_str(anchor,&format!("\n{}\n",render(RUST,&values)?));
            // Restore even if writing or invoking cargo fails. Check exact bytes.
            let result=(||->R<Output>{
                fs::write(&path,modified)?;
                let mut cmd=Command::new("cargo");
                cmd.current_dir(&root).env("CARGO_TARGET_DIR",scratch.0.join("target")).args(["test","--locked"]);
                if llvm {cmd.args(["--bin","atto-llvm"]);}else{cmd.arg("--lib");}
                Ok(cmd.args(["shared_native_publication_parity","--","--nocapture"]).output()?)
            })();
            fs::write(&path,&original)?;
            if fs::read(&path)?!=original{return fail("adapter did not restore exact bytes");}
            clean(&root,head)?;
            let out=checked(result?,"native cargo test")?;
            print!("{out}");
            require_marker(&out,true)
        }
        _=>fail("unknown backend"),
    };
    clean(&root,head)?;
    result
}
fn main(){if let Err(e)=run(){eprintln!("{e}");std::process::exit(1);}}
#[cfg(test)]
mod tests{
    use super::*;
    #[test] fn anchor_versions_and_ambiguity(){
        for s in ["\nmod tests{\n    use super::*;","\nmod tests {\n    use super::*;"]{
            assert_eq!(rust_anchor(s).unwrap(),s.len());
            assert!(rust_anchor(&format!("{s}{s}")).is_err());
        }
        assert!(rust_anchor("\nmod other {").is_err());
    }
    #[test] fn rendering_is_single_pass(){
        let values=BTreeMap::from([("A","@@B@@".into()),("B","second".into())]);
        assert_eq!(render("x@@A@@y@@B@@",&values).unwrap(),"x@@B@@ysecond");
        assert!(render("@@missing@@",&values).is_err());
    }
    #[test] fn receipt_is_not_a_substring(){
        assert!(require_marker(&format!("prefix {MARKER}"),false).is_err());
        assert!(require_marker(MARKER,true).is_err());
        assert!(require_marker(&format!("{MARKER}\ntest result: ok. 1 passed; 0 failed; 0 ignored"),true).is_ok());
    }
}

const FORGE: &str = r###"
int main(){
    const std::string a=@@A@@,b=@@B@@,invalid=@@INVALID@@;
    LinkedObjectSession s(assemble);
    auto first=s.build_checked(a,[&](const ObjectGeneration& x){guest(x,42);});
    require(first.compiled==4&&first.reused==0,"cold");
    for(const std::string& source:std::array<std::string,6>{@@PERMS@@}){
        auto r=s.build_checked(source,[&](const ObjectGeneration& x){guest(x,42);});
        require(r.compiled==0&&r.reused==4&&r.objects==first.objects,"permutation");
    }
    bool denied=false;
    try{(void)s.build(invalid);}catch(const std::runtime_error&){denied=true;}
    require(denied,"invalid admitted");
    bool callback=false;denied=false;
    try{(void)s.build_checked(b,[&](const ObjectGeneration& x){
        guest(x,43);require(x.compiled==1&&x.reused==3,"edit");
        callback=true;throw std::runtime_error("reject candidate");
    });}catch(const std::runtime_error&){denied=true;}
    require(callback&&denied,"validator not enforced");
    auto old=s.build(a);require(old.reused==4&&old.objects==first.objects,"rollback");
    auto accepted=s.build_checked(b,[&](const ObjectGeneration& x){guest(x,43);});
    require(accepted.compiled==1&&accepted.reused==3,"accepted edit");
    auto hit=s.build_checked(b,[&](const ObjectGeneration& x){guest(x,43);});
    require(hit.compiled==0&&hit.reused==4&&hit.objects==accepted.objects,"warm");
    auto cold=s.build(b,true);guest(cold,43);require(cold.objects==accepted.objects,"cold bytes");
    std::cout<<"SHARED_NATIVE_PUBLICATION_PASS permutations=6 rollback=pass guests=42/43\n";
}
"###;
const RUST: &str = r###"
    #[test]
    fn shared_native_publication_parity() {
        let a=@@A@@;let b=@@B@@;let invalid=@@INVALID@@;
        let mut s=@@SESSION@@;
        let first=s.build_checked(a,false,|x|{@@EXEC42@@ Ok(())}).unwrap();
        assert_eq!((first.compiled,first.reused),(@@N@@,0));
        for source in [@@PERMS@@] {
            let r=s.build_checked(source,false,|x|{@@EXEC42@@ Ok(())}).unwrap();
            assert_eq!((r.compiled,r.reused),(0,@@N@@));
        }
        assert!(s.build(invalid,false).is_err());
        let mut called=false;
        let result=s.build_checked(b,false,|x|{
            @@EXEC43@@
            assert_eq!((x.compiled,x.reused),(1,@@N_MINUS@@));
            called=true;Err("reject candidate".into())
        });
        assert!(called&&result.is_err());
        let old=s.build_checked(a,false,|x|{@@EXEC42@@ Ok(())}).unwrap();
        assert_eq!((old.compiled,old.reused),(0,@@N@@));
        let accepted=s.build_checked(b,false,|x|{@@EXEC43@@ Ok(())}).unwrap();
        assert_eq!((accepted.compiled,accepted.reused),(1,@@N_MINUS@@));
        let hit=s.build_checked(b,false,|x|{@@EXEC43@@ Ok(())}).unwrap();
        assert_eq!((hit.compiled,hit.reused),(0,@@N@@));
        let cold=s.build_checked(b,true,|x|{@@EXEC43@@ Ok(())}).unwrap();
        assert_eq!((cold.compiled,cold.reused),(@@N@@,0));
        @@EQUAL@@
        println!("SHARED_NATIVE_PUBLICATION_PASS permutations=6 rollback=pass guests=42/43");
    }
"###;
