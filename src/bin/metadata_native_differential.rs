//! Native LLVM/Forge metadata differential; requires real compiler artifacts.
use serde_json::json;
use sha2::{Digest, Sha256};
use std::collections::BTreeSet;
use std::ffi::OsStr;
use std::fs;
use std::io::Read;
use std::os::unix::fs::DirBuilderExt;
use std::os::unix::process::ExitStatusExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Output};
use std::time::{SystemTime, UNIX_EPOCH};

type R<T> = Result<T, String>;

fn require(ok: bool, why: &str) -> R<()> {
    if ok { Ok(()) } else { Err(why.into()) }
}
fn io<T>(result: std::io::Result<T>) -> R<T> { result.map_err(|e| e.to_string()) }

#[derive(Debug)]
struct Case { id: String, want: String, source: Vec<u8> }

// RFC 4648 canonical padded base64. Reject nonzero padding bits and
// whitespace instead of silently decoding ambiguous corpus rows.
fn decode(input: &str) -> R<Vec<u8>> {
    let b = input.as_bytes();
    require(!b.is_empty() && b.len() % 4 == 0 && b.len() <= 5464, "invalid base64 length")?;
    let val = |c: u8| -> R<u8> {
        match c {
            b'A'..=b'Z' => Ok(c - b'A'),
            b'a'..=b'z' => Ok(c - b'a' + 26),
            b'0'..=b'9' => Ok(c - b'0' + 52),
            b'+' => Ok(62), b'/' => Ok(63),
            _ => Err("invalid base64 digit".into()),
        }
    };
    let mut out = Vec::new();
    for (i, q) in b.chunks_exact(4).enumerate() {
        let last = (i + 1) * 4 == b.len();
        let a = val(q[0])?;
        let v = val(q[1])?;
        out.push((a << 2) | (v >> 4));
        if q[2] == b'=' {
            require(last && q[3] == b'=' && v & 15 == 0, "invalid double padding")?;
        } else {
            let c = val(q[2])?;
            out.push((v << 4) | (c >> 2));
            if q[3] == b'=' {
                require(last && c & 3 == 0, "invalid single padding")?;
            } else {
                out.push((c << 6) | val(q[3])?);
            }
        }
    }
    require(!out.is_empty() && out.len() <= 4096 && std::str::from_utf8(&out).is_ok(), "invalid source payload")?;
    Ok(out)
}

fn corpus(data: &[u8], digest: &str) -> R<Vec<Case>> {
    require(data.len() <= 262144 && data.ends_with(b"\n") && !data.contains(&b'\r') && data.is_ascii(), "invalid corpus framing")?;
    require(format!("{:x}", Sha256::digest(data)) == digest, "corpus digest mismatch")?;
    let text = std::str::from_utf8(data).map_err(|e| e.to_string())?;
    let mut ids = BTreeSet::new();
    let mut cases = Vec::new();
    for line in text.strip_suffix('\n').ok_or("missing newline")?.split('\n') {
        let fields: Vec<_> = line.split('\t').collect();
        require(fields.len() == 3, "invalid field count")?;
        let (id, want, encoded) = (fields[0], fields[1], fields[2]);
        require(!id.is_empty() && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-') && ids.insert(id), "invalid or duplicate case id")?;
        require(matches!(want, "reject" | "trap") || want.parse::<i64>().is_ok_and(|n| n.to_string() == want), "invalid expected result")?;
        cases.push(Case { id: id.into(), want: want.into(), source: decode(encoded)? });
    }
    Ok(cases)
}

// GNU timeout preserves a real signal termination (unlike treating exit 132
// as SIGILL). The shell executes only a fixed script with positional argv.
fn run(program: &Path, args: &[&OsStr]) -> R<Output> {
    io(Command::new("timeout").args(["--kill-after=2s", "30s", "sh", "-c",
        "ulimit -c 0; exec \"$@\"", "atto-native"])
        .arg(program).args(args).output())
}
fn ok(out: &Output, label: &str) -> R<()> {
    require(out.status.success(), &format!("{label}: {}, {}", out.status,
        String::from_utf8_lossy(&out.stderr[..out.stderr.len().min(2000)])))
}
fn reject(out: &Output) -> bool {
    out.status.code() == Some(1) && out.stdout.is_empty()
        && out.stderr.windows(b"E_METADATA_CLOSED".len()).any(|w| w == b"E_METADATA_CLOSED")
}
fn trap(out: &Output) -> bool {
    matches!(out.status.signal(), Some(4 | 5)) && out.stdout.is_empty()
}

struct Work(PathBuf);
impl Work {
    fn new() -> R<Self> {
        let nonce = SystemTime::now().duration_since(UNIX_EPOCH).map_err(|e| e.to_string())?.as_nanos();
        let path = std::env::temp_dir().join(format!("atto-metadata-native-{}-{nonce}", std::process::id()));
        io(fs::DirBuilder::new().mode(0o700).create(&path))?;
        Ok(Self(path))
    }
}
impl Drop for Work { fn drop(&mut self) { let _ = fs::remove_dir_all(&self.0); } }

#[derive(Default, Debug, PartialEq, Eq)]
struct Counts { cases: usize, executions: usize, rejections: usize, traps: usize, unsupported: usize }
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Profile { Llvm, ForgeEight, ForgeFull, Cranelift }
impl Profile {
    fn parse(s: &str) -> R<Self> {
        match s { "llvm" => Ok(Self::Llvm), "forge" => Ok(Self::ForgeEight),
            "forge-full" => Ok(Self::ForgeFull), "cranelift" => Ok(Self::Cranelift), _ => Err("unknown backend/profile".into()) }
    }
    fn forge(self) -> bool { matches!(self, Self::ForgeEight | Self::ForgeFull) }
    fn unsupported(self, case: &Case) -> bool { self == Self::ForgeEight && case.id == "max-arity" }
    fn expected(self) -> Counts {
        let unsupported = usize::from(self == Self::ForgeEight);
        Counts { cases: 90, executions: (90 - 13 - unsupported) * 2,
            rejections: 13, traps: 20, unsupported }
    }
}
const CRANELIFT_HARNESS: &str = r#"#include <stdio.h>
#include <stdint.h>
#include <inttypes.h>
extern int32_t oreslang_scalar_entry(int64_t,int64_t,int64_t,int64_t,int64_t*);
int main(void) {
    const int64_t sentinel = INT64_C(0x123456789abcdef);
    int64_t value = sentinel;
    int32_t status = oreslang_scalar_entry(0,0,0,0,&value);
    if(status == 1 && value == sentinel) {
        puts("trap:1");
        return 0;
    }
    if(status != 0) return 2;
    printf("%" PRId64 "\n", value);
    return 0;
}
"#;
fn cranelift_trap(out: &Output) -> bool {
    out.status.success() && out.stdout == b"trap:1\n" && out.stderr.is_empty()
}
fn qualify(profile: Profile, compiler: &Path, clang: &Path, cases: &[Case]) -> R<Counts> {
    let forge = profile.forge();
    require(cases.len() == 90 && cases.iter().filter(|c| c.want == "reject").count() == 13
        && cases.iter().filter(|c| c.want == "trap").count() == 10, "wrong corpus cardinality")?;
    require(cases.iter().any(|c| c.id == "max-arity" && c.want != "reject" && c.want != "trap"), "missing positive max-arity case")?;
    let compiler = io(compiler.canonicalize())?;
    let work = Work::new()?;
    let source = work.0.join("main.atto");
    let artifact = work.0.join(if forge { "main.s" } else if profile == Profile::Cranelift { "main.o" } else { "main.ll" });
    let harness = work.0.join("harness.c");
    let binary = work.0.join("guest");
    if profile == Profile::Cranelift {
        io(fs::write(&harness, CRANELIFT_HARNESS))?;
    } else {
        let entry = if forge { "oresforge_entry" } else { "atto_metadata_entry" };
        io(fs::write(&harness, format!("#include <stdio.h>\n#include <stdint.h>\n#include <inttypes.h>\nextern int64_t {entry}(void);\nint main(void){{printf(\"%\" PRId64 \"\\n\", {entry}());return 0;}}\n")))?;
    }
    let mut counts = Counts::default();
    for case in cases {
        io(fs::write(&source, &case.source))?;
        let compiled = if forge {
            run(&compiler, &[OsStr::new("emit-metadata-scalar-asm-v1"), OsStr::new("x86_64"), source.as_os_str()])?
        } else if profile == Profile::Cranelift {
            run(&compiler, &[OsStr::new("emit-metadata-scalar-object-v1"), source.as_os_str()])?
        } else {
            run(&compiler, &[OsStr::new("--experimental-metadata-scalar-v1"), source.as_os_str()])?
        };
        counts.cases += 1;
        let unsupported = profile.unsupported(case);
        if case.want == "reject" || unsupported {
            require(reject(&compiled), &format!("{}: expected explicit rejection, got {}", case.id, compiled.status))?;
            if unsupported { counts.unsupported += 1; } else { counts.rejections += 1; }
            continue;
        }
        ok(&compiled, &format!("{} compile", case.id))?;
        require(!compiled.stdout.is_empty(), "empty compiler artifact")?;
        io(fs::write(&artifact, &compiled.stdout))?;
        for opt in ["-O0", "-O2"] {
            if binary.exists() { io(fs::remove_file(&binary))?; }
            let linked = run(clang, &[OsStr::new(opt), artifact.as_os_str(), harness.as_os_str(), OsStr::new("-o"), binary.as_os_str()])?;
            ok(&linked, &format!("{} link {opt}", case.id))?;
            let out = run(&binary, &[])?;
            if case.want == "trap" {
                require(if profile == Profile::Cranelift { cranelift_trap(&out) } else { trap(&out) },
                    &format!("{}: expected exact backend-specific checked fault, got {}", case.id, out.status))?;
                counts.traps += 1;
            } else {
                ok(&out, &format!("{} guest {opt}", case.id))?;
                require(out.stdout == format!("{}\n", case.want).as_bytes(), &format!("{}: wrong guest stdout", case.id))?;
            }
            counts.executions += 1;
        }
    }
    require(counts == profile.expected(), "wrong final counts")?;
    Ok(counts)
}

fn main_result() -> R<()> {
    let a: Vec<String> = std::env::args().skip(1).collect();
    require(a.len() == 4 || (a.len() == 6 && a[4] == "--clang"),
        "usage: metadata_native_differential llvm|forge|forge-full|cranelift COMPILER CORPUS SHA256 [--clang PATH]")?;
    let profile = Profile::parse(&a[0])?;
    // Bound allocation before validating the framing/digest.
    let mut data = Vec::new();
    io(io(fs::File::open(&a[2]))?.take(262145).read_to_end(&mut data))?;
    let cases = corpus(&data, &a[3])?;
    let counts = qualify(profile, Path::new(&a[1]), Path::new(a.get(5).map(String::as_str).unwrap_or("clang")), &cases)?;
    println!("METADATA_NATIVE_DIFFERENTIAL {}", json!({"backend": a[0], "cases": counts.cases,
        "executions": counts.executions, "rejections": counts.rejections, "traps": counts.traps,
        "unsupported": counts.unsupported}));
    Ok(())
}
fn main() {
    if let Err(e) = main_result() { eprintln!("METADATA_NATIVE_DIFFERENTIAL_FAIL {e}"); std::process::exit(1); }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn parse(data: &[u8]) -> R<Vec<Case>> { corpus(data, &format!("{:x}", Sha256::digest(data))) }
    #[test]
    fn canonical_base64() {
        assert_eq!(decode("YQ==").unwrap(), b"a");
        assert_eq!(decode("YWI=").unwrap(), b"ab");
        assert_eq!(decode("YWJj").unwrap(), b"abc");
        for bad in ["YR==", "YWJ=", "YQ==YQ==", "YQ=!", "YQ", "YQ= ", "/w==", ""] {
            assert!(decode(bad).is_err(), "{bad}");
        }
    }
    #[test]
    fn corpus_fails_closed() {
        let good = b"case-1\t42\tYQ==\n";
        assert_eq!(parse(good).unwrap()[0].source, b"a");
        assert!(corpus(good, "wrong").is_err());
        for bad in [b"x\t01\tYQ==\n".as_slice(), b"x\t0\tYQ==\nx\t0\tYQ==\n",
            b"x\t0\tYQ==\r\n", b"x\t0\tYQ==", b"x\t0\tYQ==\textra\n", b"x\t9223372036854775808\tYQ==\n"] {
            assert!(parse(bad).is_err());
        }
    }
    #[test]
    fn full_arity_profile_requires_execution_not_rejection() {
        let c = Case { id: "max-arity".into(), want: "1362".into(), source: vec![b'a'] };
        let ordinary = Case { id: "other".into(), want: "42".into(), source: vec![b'a'] };
        for name in ["llvm", "forge", "forge-full", "cranelift"] {
            let p = Profile::parse(name).unwrap();
            assert_eq!(p.forge(), matches!(name, "forge" | "forge-full"));
            assert_eq!(p.unsupported(&c), name == "forge");
            assert!(!p.unsupported(&ordinary));
            assert_eq!(p.expected().executions, if name == "forge" { 152 } else { 154 });
            assert_eq!(p.expected().unsupported, usize::from(name == "forge"));
            assert_eq!(p.expected().rejections, 13);
            assert_eq!(p.expected().traps, 20);
        }
        assert!(Profile::parse("auto").is_err());
    }
    #[test]
    fn cranelift_harness_rejects_wrong_status_and_dirty_fault_output() {
        let work = Work::new().unwrap();
        let harness = work.0.join("harness.c");
        let fixture = work.0.join("fixture.c");
        let executable = work.0.join("guest");
        fs::write(&harness, CRANELIFT_HARNESS).unwrap();
        for (body, expected_trap, expected_stdout) in [
            ("return 1;", true, "trap:1\n"),
            ("*out=42;return 1;", false, ""),
            ("return 2;", false, ""),
            ("*out=42;return 0;", false, "42\n"),
        ] {
            fs::write(&fixture, format!("#include <stdint.h>\nint32_t oreslang_scalar_entry(int64_t a,int64_t b,int64_t c,int64_t d,int64_t*out){{{body}}}\n")).unwrap();
            let compiled = run(Path::new("clang"), &[harness.as_os_str(),fixture.as_os_str(),OsStr::new("-o"),executable.as_os_str()]).unwrap();
            assert!(compiled.status.success());
            let out = run(&executable,&[]).unwrap();
            assert_eq!(cranelift_trap(&out), expected_trap);
            assert_eq!(out.stdout, expected_stdout.as_bytes());
            assert_eq!(out.status.success(), !expected_stdout.is_empty());
        }
    }
    #[test]
    fn process_status_distinguishes_signals_from_numeric_exit() {
        let shell = Path::new("sh");
        let call = |script: &str| run(shell, &[OsStr::new("-c"), OsStr::new(script)]).unwrap();
        assert!(trap(&call("kill -ILL $$")));
        assert!(trap(&call("kill -TRAP $$")));
        assert!(!trap(&call("exit 132")));
        assert!(!trap(&call("exit 133")));
        assert!(!trap(&call("printf bad; kill -ILL $$")));
        assert!(reject(&call("printf E_METADATA_CLOSED >&2; exit 1")));
        assert!(!reject(&call("printf E_METADATA_CLOSED >&2; exit 2")));
        assert!(!reject(&call("printf bad; printf E_METADATA_CLOSED >&2; exit 1")));
    }
}
