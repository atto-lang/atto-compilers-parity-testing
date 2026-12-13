//! Host-owned ELF linkage probe using actual Atto Cranelift, LLVM and Forge provider objects.
//! Not a native Atto package resolver or production dynamic loader.
use std::{env,fs,io::{self,Write},path::{Path,PathBuf},process::{Command,Output,Stdio}};
use sha2::{Digest,Sha256};
type R<T>=Result<T,Box<dyn std::error::Error>>;
fn err(s:impl Into<String>)->Box<dyn std::error::Error>{io::Error::other(s.into()).into()}
fn check(b:bool,s:&str)->R<()>{if !b{return Err(err(s));}Ok(())}
fn run(cmd:&str,args:&[&str],d:&Path,input:Option<&str>)->R<Output>{
    let mut c=Command::new(cmd);
    c.args(args).current_dir(d).env_remove("LD_PRELOAD").env_remove("LD_LIBRARY_PATH").env_remove("LD_AUDIT")
        .stdout(Stdio::piped()).stderr(Stdio::piped());
    if input.is_some(){c.stdin(Stdio::piped());}else{c.stdin(Stdio::null());}
    let mut child=c.spawn()?;
    if let Some(s)=input{child.stdin.take().ok_or_else(||err("stdin"))?.write_all(s.as_bytes())?;}
    Ok(child.wait_with_output()?)
}
fn ok(cmd:&str,args:&[&str],d:&Path,input:Option<&str>)->R<Vec<u8>>{
    let o=run(cmd,args,d,input)?;
    if !o.status.success(){return Err(err(format!("{cmd} {args:?}: {:?} {}",o.status,String::from_utf8_lossy(&o.stderr))));}
    Ok(o.stdout)
}
fn reject(cmd:&str,args:&[&str],d:&Path,input:Option<&str>,why:&str)->R<()>{
    let o=run(cmd,args,d,input)?;
    check(o.status.code().is_some_and(|c|c!=0),why)?;
    Ok(())
}
struct Scratch(PathBuf);
impl Scratch{
    fn new()->R<Self>{
        use std::os::unix::fs::DirBuilderExt;
        for i in 0..64{
            let p=env::temp_dir().join(format!("atto-elf-link-{}-{i}",std::process::id()));
            match fs::DirBuilder::new().mode(0o700).create(&p){
                Ok(())=>return Ok(Self(p)),
                Err(e) if e.kind()==io::ErrorKind::AlreadyExists=>continue,
                Err(e)=>return Err(e.into()),
            }
        }
        Err(err("scratch allocation"))
    }
}
impl Drop for Scratch{fn drop(&mut self){let _=fs::remove_dir_all(&self.0);}}
fn hash(p:&Path)->R<String>{Ok(format!("{:x}",Sha256::digest(fs::read(p)?)))}
#[derive(Clone,Copy,PartialEq,Eq)]
enum Backend { Cranelift, Llvm, Forge }
impl Backend {
    fn name(self)->&'static str {match self{Self::Cranelift=>"CRANELIFT",Self::Llvm=>"LLVM",Self::Forge=>"FORGE"}}
}
fn provider(backend:Backend,driver:&str,d:&Path,source:&str,slot:&str,arity:&str)->R<()>{
    let bytes=match backend{
        Backend::Cranelift=>ok(driver,&["emit-namespace-provider-object","billing","value",arity],d,Some(source))?,
        // These two existing closed-world compilers do not expose the
        // provider namespace CLI. Admit only the exact host fixture shape.
        // The adapter selects the namespace and translates the entry name;
        // do not credit this as backend-native namespace or ABI admission.
        Backend::Llvm|Backend::Forge=>{
            let literal=source.strip_prefix("namespace billing;\npub fnc value(): int { return ")
                .and_then(|s|s.strip_suffix("; }\n"))
                .ok_or_else(||err("unsupported host provider shape"))?;
            check(arity=="0"&&matches!(literal,"39"|"3"|"40"),"unsupported provider literal")?;
            let src=format!("pub fnc main(): int {{ return {literal}; }}\n");
            fs::write(d.join("provider.atto"),&src)?;
            if backend==Backend::Llvm {
                ok(driver,&["provider.atto","-o","provider.ll","--emit-llvm","--freestanding-core"],d,None)?;
                ok("clang",&["-fPIC","-c","provider.ll","-o","provider.o"],d,None)?;
            }else{
                let asm=ok(driver,&[],d,Some(&src))?;
                fs::write(d.join("provider.s"),asm)?;
                ok("cc",&["-fPIC","-c","provider.s","-o","provider.o"],d,None)?;
            }
            fs::read(d.join("provider.o"))?
        }
    };
    check(bytes.starts_with(b"\x7fELF")&&!bytes.is_empty()&&bytes.len()<=1024*1024,"real bounded ELF required")?;
    let raw=format!("{slot}.raw.o");let dst=format!("{slot}.o");
    fs::write(d.join(&raw),bytes)?;
    let entry=match backend{Backend::Cranelift=>"oreslang_scalar_entry",Backend::Llvm=>"main",Backend::Forge=>"oresforge_entry_effect"};
    let rename=format!("{entry}=atto_pkg_{slot}_value");
    if backend==Backend::Forge {
        // Each independently emitted closed program has other public entry
        // wrappers; make those private to its own object, not interposable.
        ok("objcopy",&["--redefine-sym",&rename,"--localize-symbol=oresforge_entry","--localize-symbol=oresforge_entry_checked",&raw,&dst],d,None)?;
    }else{
        ok("objcopy",&["--redefine-sym",&rename,&raw,&dst],d,None)?;
    }
    Ok(())
}
fn library(d:&Path,slot:&str,object:&str)->R<()>{
    let archive=format!("libatto_pkg_{slot}.a");
    let shared=format!("libatto_pkg_{slot}.so");
    let soname=format!("-Wl,-soname,{shared}");
    ok("ar",&["rcsD",&archive,object],d,None)?;
    ok("cc",&["-shared","-Wl,-z,defs","-Wl,-z,noexecstack",&soname,object,"-o",&shared],d,None)?;
    let a=fs::read(d.join(&archive))?;let s=fs::read(d.join(&shared))?;
    check(a.starts_with(b"!<arch>\n")&&s.starts_with(b"\x7fELF"),"actual archive/shared object required")?;
    Ok(())
}
fn observe(d:&Path,exe:&str,expected:&str)->R<()>{
    let out=ok(exe,&[],d,None)?;
    check(out==expected.as_bytes(),&format!("{exe}: expected {expected:?}, got {:?}",String::from_utf8_lossy(&out)))
}
fn needed(d:&Path,exe:&str,expect:bool)->R<()>{
    let info=String::from_utf8(ok("readelf",&["-d",exe],d,None)?)?;
    for name in ["libatto_pkg_a.so","libatto_pkg_b.so"]{
        check(info.lines().any(|line|line.contains("(NEEDED)")&&line.contains(name))==expect,"wrong provider DT_NEEDED")?;
    }
    let stack=String::from_utf8(ok("readelf",&["-W","-l",exe],d,None)?)?;
    let lines:Vec<_>=stack.lines().filter(|l|l.trim_start().starts_with("GNU_STACK")).collect();
    check(lines.len()==1&&!lines[0].split_whitespace().any(|x|x=="RWE"),"executable stack prohibited")
}
fn probe()->R<()>{
    let mut a=env::args_os().skip(1);
    let driver=fs::canonicalize(a.next().ok_or_else(||err("usage: cranelift_link_modes DRIVER"))?)?;
    let backend=match a.next().as_deref().and_then(|s|s.to_str()){
        None|Some("cranelift")=>Backend::Cranelift,Some("llvm")=>Backend::Llvm,Some("forge")=>Backend::Forge,
        _=>return Err(err("unknown backend"))
    };
    check(a.next().is_none(),"unexpected argument")?;
    let driver=driver.to_str().ok_or_else(||err("driver path encoding"))?;
    let scratch=Scratch::new()?;let d=&scratch.0;
    // Distinct package slots are explicitly selected by the host adapter.
    // Both providers have the same namespace and declaration spelling.
    const A:&str="namespace billing;\npub fnc value(): int { return 39; }\n";
    const B:&str="namespace billing;\npub fnc value(): int { return 3; }\n";
    const EDIT:&str="namespace billing;\npub fnc value(): int { return 40; }\n";
    const BAD:&str="namespace billing;\npub fnc value(int x): int { return x; }\n";
    provider(backend,driver,d,A,"a","0")?;provider(backend,driver,d,B,"b","0")?;
    check(hash(&d.join("a.o"))?!=hash(&d.join("b.o"))?,"provider object identity")?;
    library(d,"a","a.o")?;library(d,"b","b.o")?;
    // C consumer is a trusted ABI test adapter, not an Atto-compiled app.
    let host=match backend {
        Backend::Cranelift=>r#"#include <stdint.h>
#include <stdio.h>
extern int32_t atto_pkg_a_value(int64_t,int64_t,int64_t,int64_t,int64_t*);
extern int32_t atto_pkg_b_value(int64_t,int64_t,int64_t,int64_t,int64_t*);
int main(void) {
  int64_t a=-1,b=-1;
  if(atto_pkg_a_value(0,0,0,0,&a)||atto_pkg_b_value(0,0,0,0,&b))return 2;
  printf("%lld %lld %lld\n",(long long)a,(long long)b,(long long)(a+b));
  return 0;
}
"#,
        Backend::Llvm=>r#"#include <stdio.h>
extern int atto_pkg_a_value(void);
extern int atto_pkg_b_value(void);
int main(void){int a=atto_pkg_a_value(),b=atto_pkg_b_value();printf("%d %d %d\n",a,b,a+b);return 0;}
"#,
        Backend::Forge=>r#"#include <stdint.h>
#include <stdio.h>
typedef struct {int64_t value;uint64_t tag,effect;} Outcome;
extern void atto_pkg_a_value(Outcome*,int64_t,int64_t,int64_t,int64_t);
extern void atto_pkg_b_value(Outcome*,int64_t,int64_t,int64_t,int64_t);
int main(void){Outcome a={-1,99,99},b={-1,99,99};atto_pkg_a_value(&a,0,0,0,0);atto_pkg_b_value(&b,0,0,0,0);if(a.tag||a.effect||b.tag||b.effect)return 2;printf("%lld %lld %lld\n",(long long)a.value,(long long)b.value,(long long)(a.value+b.value));return 0;}
"#
    };
    fs::write(d.join("consumer.c"),host)?;
    ok("cc",&["-c","consumer.c","-o","consumer.o"],d,None)?;
    let consumer=hash(&d.join("consumer.o"))?;
    ok("cc",&["consumer.o","libatto_pkg_a.a","libatto_pkg_b.a","-Wl,-z,noexecstack","-o","static_guest"],d,None)?;
    ok("cc",&["consumer.o","-L.","-latto_pkg_a","-latto_pkg_b","-Wl,-rpath,$ORIGIN","-Wl,-z,now","-Wl,-z,noexecstack","-o","dynamic_guest"],d,None)?;
    needed(d,"static_guest",false)?;needed(d,"dynamic_guest",true)?;
    let static_hash=hash(&d.join("static_guest"))?;let dynamic_hash=hash(&d.join("dynamic_guest"))?;
    let observer=hash(&d.join("libatto_pkg_b.so"))?;
    observe(d,"./static_guest","39 3 42\n")?;observe(d,"./dynamic_guest","39 3 42\n")?;
    // Compiler must reject an ABI-incompatible source before replacing its artifact.
    if backend==Backend::Cranelift {
        reject(driver,&["emit-namespace-provider-object","billing","value","0"],d,Some(BAD),"incompatible arity admitted")?;
        reject(driver,&["emit-namespace-provider-object","identity","value","0"],d,Some(A),"foreign namespace admitted")?;
        reject(driver,&["emit-namespace-provider-object","billing","value","0"],d,Some(&A.replace("pub fnc","fnc")),"private symbol admitted")?;
    } else {
        for bad in [BAD.to_owned(),A.replace("billing","identity"),A.replace("pub fnc","fnc")] {
            check(provider(backend,driver,d,&bad,"a","0").is_err(),"host provider gate accepted unsupported input")?;
        }
    }
    observe(d,"./dynamic_guest","39 3 42\n")?;
    // Replace only one provider; original consumer and other provider stay byte-identical.
    provider(backend,driver,d,EDIT,"a","0")?;library(d,"a","a.o")?;
    observe(d,"./dynamic_guest","40 3 43\n")?;
    observe(d,"./static_guest","39 3 42\n")?;
    check(hash(&d.join("dynamic_guest"))?==dynamic_hash&&hash(&d.join("static_guest"))?==static_hash&&
          hash(&d.join("consumer.o"))?==consumer&&hash(&d.join("libatto_pkg_b.so"))?==observer,"unrelated artifact changed")?;
    ok("cc",&["consumer.o","libatto_pkg_a.a","libatto_pkg_b.a","-Wl,-z,noexecstack","-o","static_relinked"],d,None)?;
    observe(d,"./static_relinked","40 3 43\n")?;
    fs::rename(d.join("libatto_pkg_a.so"),d.join("saved.so"))?;
    reject("./dynamic_guest",&[],d,None,"missing provider admitted")?;
    observe(d,"./static_relinked","40 3 43\n")?;
    // Actual wrong-symbol dynamic library: loader with eager binding rejects it.
    ok("cc",&["-shared","-Wl,-z,defs","-Wl,-z,noexecstack","-Wl,-soname,libatto_pkg_a.so","b.o","-o","libatto_pkg_a.so"],d,None)?;
    reject("./dynamic_guest",&[],d,None,"missing required ABI symbol admitted")?;
    fs::rename(d.join("saved.so"),d.join("libatto_pkg_a.so"))?;
    observe(d,"./dynamic_guest","40 3 43\n")?;
    check(hash(&d.join("dynamic_guest"))?==dynamic_hash,"dynamic application changed")?;
    println!("{}_ELF_LINK_MODES_PASS static=42/43 dynamic=42/43 consumer_unchanged=true observer_unchanged=true negative=5 scope=HOST_ABI_ADAPTER",backend.name());
    Ok(())
}
fn main(){if let Err(e)=probe(){eprintln!("{e}");std::process::exit(1);}}
