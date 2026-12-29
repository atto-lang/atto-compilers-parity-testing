//! Backends. Each compiles one generated program and runs it, reporting an
//! observation. Two kinds:
//!
//! - **Full-value adapters** (`rs`, `llvm`) read the whole i64 result of
//!   `main`, so a wrong high bit is still a mismatch.
//! - **Template backends** (`<name>.tpl`) reuse the parity runner's
//!   `ORES_PARITY_<BACKEND>_COMPILE` / `_RUN` templates (docs/BACKEND_ADAPTERS.md)
//!   and so see only an exit status. They compile the self-checking variant
//!   of the program (`lang::print_self_checking`): exit 42 means the
//!   oracle's value came back, 43 means another value did, and any other
//!   exit status or signal counts as a trap. That is weaker evidence: a
//!   crash for another reason also looks like a trap.

use sha2::{Digest, Sha256};
use std::env;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use crate::lang::Outcome;

/// The parity runner's backend names (src/main.rs BACKENDS).
const TEMPLATE_BACKENDS: [&str; 11] = [
    "llvm",
    "java",
    "wasm",
    "dotnet",
    "forge",
    "cranelift",
    "js",
    "rs",
    "hdl",
    "realtime",
    "atto",
];
const TIMEOUT: Duration = Duration::from_secs(20);
const MAX_CAPTURE_BYTES: usize = 1024 * 1024;

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Obs {
    Value(i64),
    /// Self-checking program returned normally with a value other than the
    /// oracle's (the value itself is not observable).
    OtherValue,
    Trap(String),
    Reject(String),
    Infra(String),
}

impl Obs {
    pub fn kind(&self) -> &'static str {
        match self {
            Obs::Value(_) | Obs::OtherValue => "value",
            Obs::Trap(_) => "trap",
            Obs::Reject(_) => "compile_reject",
            Obs::Infra(_) => "infra_error",
        }
    }
    pub fn detail(&self) -> Option<&str> {
        match self {
            Obs::Trap(d) | Obs::Reject(d) | Obs::Infra(d) => Some(d),
            _ => None,
        }
    }
}

pub enum Kind {
    Rs {
        attoc: PathBuf,
        node: String,
        runner: PathBuf,
    },
    Llvm {
        llvmc: PathBuf,
        clang: String,
    },
    Template {
        compile: String,
        run: String,
    },
}

pub struct Backend {
    pub name: String,
    pub tool: String,
    pub tool_sha256: Option<String>,
    pub kind: Kind,
}

impl Backend {
    /// Whether this backend compiles the self-checking variant.
    pub fn self_checking(&self) -> bool {
        matches!(self.kind, Kind::Template { .. })
    }

    /// `source` is the full program for full-value adapters and the
    /// self-checking variant for template backends; `expected` is needed to
    /// interpret a template backend's exit status.
    pub fn observe(&self, source: &str, expected: &Outcome, dir: &Path) -> Obs {
        let src = dir.join(format!("{}.atto", safe(&self.name)));
        if let Err(e) = fs::write(&src, source) {
            return Obs::Infra(format!("write source: {e}"));
        }
        match &self.kind {
            Kind::Rs {
                attoc,
                node,
                runner,
            } => observe_rs(attoc, node, runner, &src, dir),
            Kind::Llvm { llvmc, clang } => observe_llvm(llvmc, clang, &src, dir),
            Kind::Template { compile, run } => {
                observe_template(&self.name, compile, run, &src, expected, dir)
            }
        }
    }
}

fn safe(s: &str) -> String {
    s.chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect()
}

// ------------------------------------------------------------ process runner

pub struct Run {
    pub code: Option<i32>,
    pub signal: Option<i32>,
    pub stdout: String,
    pub stderr: String,
    pub failure: Option<String>,
}

fn read_bounded(mut pipe: impl Read) -> (Vec<u8>, bool) {
    let (mut bytes, mut exceeded, mut chunk) = (Vec::new(), false, [0u8; 8192]);
    loop {
        match pipe.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => {
                let take = n.min(MAX_CAPTURE_BYTES.saturating_sub(bytes.len()));
                bytes.extend_from_slice(&chunk[..take]);
                exceeded |= take < n;
            }
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(_) => break,
        }
    }
    (bytes, exceeded)
}

/// Like the parity runner's `invoke`: own process group, bounded capture,
/// and a timeout that kills the whole group.
pub fn run(argv: &[String], cwd: &Path) -> Run {
    let fail = |m: String| Run {
        code: None,
        signal: None,
        stdout: String::new(),
        stderr: String::new(),
        failure: Some(m),
    };
    let Some((prog, args)) = argv.split_first() else {
        return fail("empty command".into());
    };
    let mut cmd = Command::new(prog);
    cmd.args(args)
        .current_dir(cwd)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
    }
    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(e) => return fail(format!("spawn {prog}: {e}")),
    };
    let out = child.stdout.take().expect("piped stdout");
    let err = child.stderr.take().expect("piped stderr");
    let out = std::thread::spawn(move || read_bounded(out));
    let err = std::thread::spawn(move || read_bounded(err));
    let start = Instant::now();
    let mut timed_out = false;
    let status = loop {
        match child.try_wait() {
            Ok(Some(s)) => break Ok(s),
            Ok(None) if start.elapsed() >= TIMEOUT => {
                timed_out = true;
                #[cfg(unix)]
                unsafe {
                    libc::killpg(child.id() as libc::pid_t, libc::SIGKILL);
                }
                let _ = child.kill();
                break child.wait();
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(5)),
            Err(e) => break Err(e),
        }
    };
    let (out, out_over) = out.join().unwrap_or_default();
    let (err, err_over) = err.join().unwrap_or_default();
    let status = match status {
        Ok(s) => s,
        Err(e) => return fail(format!("wait: {e}")),
    };
    #[cfg(unix)]
    let signal = {
        use std::os::unix::process::ExitStatusExt;
        status.signal()
    };
    #[cfg(not(unix))]
    let signal = None;
    let failure = if timed_out {
        Some(format!("timeout after {}s", TIMEOUT.as_secs()))
    } else if out_over || err_over {
        Some(format!("output exceeded {MAX_CAPTURE_BYTES} bytes"))
    } else {
        None
    };
    Run {
        code: status.code(),
        signal,
        stdout: String::from_utf8_lossy(&out).into_owned(),
        stderr: String::from_utf8_lossy(&err).into_owned(),
        failure,
    }
}

fn first_line(s: &str) -> String {
    s.trim()
        .lines()
        .next()
        .unwrap_or("")
        .chars()
        .take(300)
        .collect()
}

fn argv(parts: &[&dyn AsRef<std::ffi::OsStr>]) -> Vec<String> {
    parts
        .iter()
        .map(|p| p.as_ref().to_string_lossy().into_owned())
        .collect()
}

fn signal_name(sig: i32) -> String {
    #[cfg(unix)]
    {
        match sig {
            libc::SIGTRAP => return "SIGTRAP".into(),
            libc::SIGILL => return "SIGILL".into(),
            libc::SIGABRT => return "SIGABRT".into(),
            libc::SIGSEGV => return "SIGSEGV".into(),
            libc::SIGBUS => return "SIGBUS".into(),
            libc::SIGFPE => return "SIGFPE".into(),
            libc::SIGKILL => return "SIGKILL".into(),
            _ => {}
        }
    }
    format!("signal {sig}")
}

// -------------------------------------------------------------- rs (wasm)
// atto-source.rs `attoc` emits an atto.browser.guest.v2 module; the repo's
// tools/guest/run-wasm-i64.mjs runs import-free guests, prints main's i64,
// and fails on a guest trap or a nonzero panic_code.

fn observe_rs(attoc: &Path, node: &str, runner: &Path, src: &Path, dir: &Path) -> Obs {
    let wasm = dir.join("rs.wasm");
    let c = run(&argv(&[&attoc, &src, &"-o", &wasm]), dir);
    if let Some(f) = c.failure {
        return Obs::Infra(format!("attoc: {f}"));
    }
    match c.code {
        Some(0) => {}
        Some(1) => return Obs::Reject(first_line(&c.stderr)),
        _ => {
            return Obs::Infra(format!(
                "attoc exit {:?}: {}",
                c.code,
                first_line(&c.stderr)
            ))
        }
    }
    // The guest runner insists on a canonical absolute path.
    let wasm = match fs::canonicalize(&wasm) {
        Ok(p) => p,
        Err(e) => return Obs::Infra(format!("canonicalize: {e}")),
    };
    let r = run(&argv(&[&node, &runner, &wasm]), dir);
    if let Some(f) = r.failure {
        return Obs::Infra(format!("wasm runner: {f}"));
    }
    if r.code == Some(0) {
        return match r.stdout.trim().parse::<i64>() {
            Ok(v) => Obs::Value(v),
            Err(_) => Obs::Infra(format!("unexpected stdout {:?}", first_line(&r.stdout))),
        };
    }
    let err = first_line(&r.stderr);
    if err.contains("WASM_GUEST_TRAP") || err.contains("WASM_PANIC_CODE_NONZERO") {
        Obs::Trap(err.replace("WASM_RUNNER_ERROR: ", ""))
    } else {
        Obs::Infra(format!("wasm runner: {err}"))
    }
}

// ------------------------------------------------------------- llvm (IR)
// oreslang-llvmc prints textual IR whose @main clamps the result to an exit
// status. The adapter renames that @main and links a C driver that prints
// the full i64 from @__oreslang_guest_main. Overflow lowers to llvm.trap,
// which arrives as SIGTRAP or SIGILL.

const DRIVER: &str = "#include <stdio.h>\nextern long long __oreslang_guest_main(void);\nint main(void) { printf(\"%lld\\n\", __oreslang_guest_main()); return 0; }\n";

fn observe_llvm(llvmc: &Path, clang: &str, src: &Path, dir: &Path) -> Obs {
    let c = run(&argv(&[&llvmc, &src]), dir);
    if let Some(f) = c.failure {
        return Obs::Infra(format!("llvmc: {f}"));
    }
    if c.code != Some(0) {
        return Obs::Reject(first_line(&c.stderr));
    }
    if !c.stdout.contains("@__oreslang_guest_main") {
        return Obs::Infra("IR has no @__oreslang_guest_main".into());
    }
    let ir = c
        .stdout
        .replacen("define i32 @main()", "define i32 @__atto_ir_main()", 1);
    let (ll, drv, exe) = (
        dir.join("llvm.ll"),
        dir.join("driver.c"),
        dir.join("llvm.exe"),
    );
    if let Err(e) = fs::write(&ll, ir).and_then(|_| fs::write(&drv, DRIVER)) {
        return Obs::Infra(format!("write IR: {e}"));
    }
    let l = run(&argv(&[&clang, &"-w", &"-O0", &ll, &drv, &"-o", &exe]), dir);
    if l.failure.is_some() || l.code != Some(0) {
        return Obs::Infra(format!(
            "clang: {}",
            l.failure.unwrap_or_else(|| first_line(&l.stderr))
        ));
    }
    let x = run(&argv(&[&exe]), dir);
    if let Some(f) = x.failure {
        return Obs::Infra(format!("run: {f}"));
    }
    match (x.signal, x.code) {
        (Some(s), _) if s == libc_sigtrap() || s == libc_sigill() => Obs::Trap(signal_name(s)),
        (Some(s), _) => Obs::Infra(format!("run: {}", signal_name(s))),
        (None, Some(0)) => match x.stdout.trim().parse::<i64>() {
            Ok(v) => Obs::Value(v),
            Err(_) => Obs::Infra(format!("unexpected stdout {:?}", first_line(&x.stdout))),
        },
        (None, code) => Obs::Infra(format!("run: exit {code:?}")),
    }
}

#[cfg(unix)]
fn libc_sigtrap() -> i32 {
    libc::SIGTRAP
}
#[cfg(unix)]
fn libc_sigill() -> i32 {
    libc::SIGILL
}
#[cfg(not(unix))]
fn libc_sigtrap() -> i32 {
    -1
}
#[cfg(not(unix))]
fn libc_sigill() -> i32 {
    -1
}

// ------------------------------------------------------- template backends

fn expand(
    template: &str,
    source: &Path,
    artifact: &Path,
    workdir: &Path,
) -> Result<Vec<String>, String> {
    let parts = shell_words::split(template).map_err(|e| e.to_string())?;
    Ok(parts
        .into_iter()
        .map(|p| {
            p.replace("{source}", &source.to_string_lossy())
                .replace("{artifact}", &artifact.to_string_lossy())
                .replace("{workdir}", &workdir.to_string_lossy())
        })
        .collect())
}

fn observe_template(
    name: &str,
    compile: &str,
    run_t: &str,
    src: &Path,
    expected: &Outcome,
    dir: &Path,
) -> Obs {
    let artifact = dir.join(format!("{}.program", safe(name)));
    let c = match expand(compile, src, &artifact, dir) {
        Ok(a) => run(&a, dir),
        Err(e) => return Obs::Infra(format!("compile template: {e}")),
    };
    if let Some(f) = c.failure {
        return Obs::Infra(format!("compile: {f}"));
    }
    match c.code {
        Some(0) => {}
        Some(125) | None => {
            return Obs::Infra(format!(
                "compile exit {:?}: {}",
                c.code,
                first_line(&c.stderr)
            ))
        }
        Some(_) => {
            return Obs::Reject(first_line(if c.stderr.trim().is_empty() {
                &c.stdout
            } else {
                &c.stderr
            }))
        }
    }
    let r = match expand(run_t, src, &artifact, dir) {
        Ok(a) => run(&a, dir),
        Err(e) => return Obs::Infra(format!("run template: {e}")),
    };
    if let Some(f) = r.failure {
        return Obs::Infra(format!("run: {f}"));
    }
    match (r.signal, r.code, expected) {
        (Some(s), _, _) => Obs::Trap(signal_name(s)),
        (None, Some(42), Outcome::Value(v)) => Obs::Value(*v),
        (None, Some(42 | 43), _) => Obs::OtherValue,
        (None, Some(code), _) => Obs::Trap(format!("exit {code}")),
        (None, None, _) => Obs::Infra("run: no exit status".into()),
    }
}

// ------------------------------------------------------------- discovery

fn sha256_file(path: &Path) -> Option<String> {
    let bytes = fs::read(path).ok()?;
    Some(
        Sha256::digest(&bytes)
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect(),
    )
}

fn workspace_root() -> PathBuf {
    // tools/parity-runner -> repo -> directory holding the sibling repos.
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../..")
}

fn repo_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

pub fn discover() -> Vec<Backend> {
    let mut out = Vec::new();
    let ws = workspace_root();
    let attoc = env::var_os("ATTOC").map(PathBuf::from).or_else(|| {
        [
            ws.join("atto-source.rs/target/release/attoc"),
            ws.join("atto-source.rs/target/debug/attoc"),
        ]
        .into_iter()
        .find(|p| p.is_file())
    });
    let runner = repo_root().join("tools/guest/run-wasm-i64.mjs");
    if let Some(attoc) = attoc.filter(|p| p.is_file()) {
        if runner.is_file() {
            out.push(Backend {
                name: "rs".into(),
                tool: attoc.to_string_lossy().into_owned(),
                tool_sha256: sha256_file(&attoc),
                kind: Kind::Rs {
                    attoc,
                    node: env::var("NODE").unwrap_or_else(|_| "node".into()),
                    runner,
                },
            });
        }
    }
    let llvmc = env::var_os("ATTO_LLVMC")
        .map(PathBuf::from)
        .unwrap_or_else(|| ws.join("atto-source.llvm/build/oreslang-llvmc"));
    if llvmc.is_file() {
        out.push(Backend {
            name: "llvm".into(),
            tool: llvmc.to_string_lossy().into_owned(),
            tool_sha256: sha256_file(&llvmc),
            kind: Kind::Llvm {
                llvmc,
                clang: env::var("CLANG").unwrap_or_else(|_| "clang".into()),
            },
        });
    }
    for b in TEMPLATE_BACKENDS {
        let up = b.to_ascii_uppercase();
        if let (Ok(compile), Ok(run)) = (
            env::var(format!("ORES_PARITY_{up}_COMPILE")),
            env::var(format!("ORES_PARITY_{up}_RUN")),
        ) {
            out.push(Backend {
                name: format!("{b}.tpl"),
                tool: compile.clone(),
                tool_sha256: None,
                kind: Kind::Template { compile, run },
            });
        }
    }
    out
}

pub fn select(all: Vec<Backend>, names: Option<&[String]>) -> Result<Vec<Backend>, String> {
    let Some(names) = names else { return Ok(all) };
    for n in names {
        if !all.iter().any(|b| &b.name == n) {
            let have: Vec<&str> = all.iter().map(|b| b.name.as_str()).collect();
            return Err(format!(
                "backend {n} is not available on this host (available: {})",
                have.join(", ")
            ));
        }
    }
    Ok(all
        .into_iter()
        .filter(|b| names.contains(&b.name))
        .collect())
}
