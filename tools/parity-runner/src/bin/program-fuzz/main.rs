//! Differential program fuzzer for AttoLang backends.
//!
//! ```text
//! program-fuzz [--seed N] [--count N] [--backends rs,llvm,java.tpl] [--shrink-budget N]
//!              [--out DIR] [--parens arith|full] [--avoid SHAPE,...] [--quiet] [--fail-on-findings]
//! program-fuzz --show SEED:INDEX        print one program and its oracle
//! program-fuzz --replay receipt.json    re-run a finding
//! program-fuzz --list-backends
//! ```
//!
//! Each case is generated from `case_seed(seed, index)`, evaluated by the
//! reference evaluator, then compiled and run on every selected backend. A
//! disagreement is shrunk over its choice sequence and written to
//! `DIR/<signature-hash>/` with the shrunk source and a JSON receipt.
//!
//! Evidence class: exploratory. A run where every backend agrees is not a
//! parity pass for any fixture, and a finding is not a verified compiler bug
//! until it has been triaged against the spec. This binary never reads or
//! writes the corpus manifests.

mod backends;
mod gen;
mod lang;
mod prng;
mod shrink;

use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::sync::atomic::{AtomicU64, Ordering};

use backends::{Backend, Obs};
use gen::{generate, Choices, GenConfig, GENERATOR_VERSION};
use lang::{evaluate, print_program, print_self_checking, Outcome, Parens, Program};
use prng::case_seed;
use shrink::{shrink_choices, Verdict};

// ------------------------------------------------------------ classification

fn is_word(c: u8) -> bool {
    c.is_ascii_alphanumeric() || c == b'_'
}

/// Position of the first `\bE_[A-Z_]+\b`.
fn find_code(s: &str) -> Option<usize> {
    let b = s.as_bytes();
    (0..b.len()).find(|&i| {
        if !s[i..].starts_with("E_") || (i > 0 && is_word(b[i - 1])) {
            return false;
        }
        let mut j = i + 2;
        while j < b.len() && (b[j].is_ascii_uppercase() || b[j] == b'_') {
            j += 1;
        }
        j > i + 2 && (j == b.len() || !is_word(b[j]))
    })
}

fn replace_digit_runs(s: &str, with: &str) -> String {
    let mut out = String::new();
    let mut in_digits = false;
    for c in s.chars() {
        if c.is_ascii_digit() {
            if !in_digits {
                out.push_str(with);
            }
            in_digits = true;
        } else {
            in_digits = false;
            out.push(c);
        }
    }
    out
}

/// Diagnostics are reduced to their reason, so shrinking a rejection keeps
/// the same reason instead of drifting to a different one. Mirrors
/// `diagKey` in tools/program-fuzz-v1/fuzz.mjs.
pub fn diag_key(detail: &str) -> String {
    let mut msg = match find_code(detail) {
        Some(i) => detail[i..].to_string(),
        None => match detail.find(':') {
            Some(i) => detail[i + 1..].trim_start().to_string(),
            None => detail.to_string(),
        },
    };
    // [file:...]
    while let Some(i) = msg.find("[file:") {
        match msg[i..].find(']') {
            Some(j) => msg.replace_range(i..i + j + 1, ""),
            None => break,
        }
    }
    // at byte N
    let mut out = String::new();
    let mut rest = msg.as_str();
    while let Some(i) = rest.find("at byte ") {
        let after = &rest[i + 8..];
        let digits = after.bytes().take_while(u8::is_ascii_digit).count();
        out.push_str(&rest[..i + 8]);
        if digits > 0 {
            out.push('N');
        }
        rest = &after[digits..];
    }
    out.push_str(rest);
    // 'v3' 'p0' 'f1' 'fuel'
    let mut ids = String::new();
    let bytes = out.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'\'' {
            let close = out[i + 1..].find('\'').map(|j| i + 1 + j);
            if let Some(close) = close {
                let inner = &out[i + 1..close];
                let generated = inner == "fuel"
                    || (inner.len() > 1
                        && matches!(inner.as_bytes()[0], b'v' | b'p' | b'f')
                        && inner[1..].bytes().all(|c| c.is_ascii_digit()));
                if generated {
                    ids.push_str("'ID'");
                    i = close + 1;
                    continue;
                }
            }
        }
        let ch = out[i..].chars().next().unwrap();
        ids.push(ch);
        i += ch.len_utf8();
    }
    replace_digit_runs(&ids, "N")
        .trim()
        .chars()
        .take(120)
        .collect()
}

pub fn classify(oracle: &Outcome, obs: &Obs) -> String {
    let ok = match oracle {
        Outcome::Value(_) => "value",
        Outcome::Trap(_) => "trap",
        Outcome::Unbounded => "unbounded",
    };
    match obs {
        Obs::Infra(_) => "infra".into(),
        Obs::Reject(d) => format!("reject[{}]", diag_key(d)),
        _ if obs.kind() != ok => format!("{ok}->{}", obs.kind()),
        Obs::Value(v) if *oracle != Outcome::Value(*v) => "wrong_value".into(),
        Obs::OtherValue => "wrong_value".into(),
        _ => "agree".into(),
    }
}

fn signature_of(classes: &BTreeMap<String, String>) -> String {
    let mut parts: Vec<String> = classes
        .iter()
        .filter(|(_, c)| c.as_str() != "agree" && c.as_str() != "infra")
        .map(|(b, c)| format!("{b}:{c}"))
        .collect();
    parts.sort();
    parts.join(" ")
}

fn show_outcome(o: &Outcome) -> String {
    match o {
        Outcome::Value(v) => format!("value {v}"),
        Outcome::Trap(r) => format!("trap ({r})"),
        Outcome::Unbounded => "unbounded".into(),
    }
}

fn show_obs(o: &Obs) -> String {
    match o {
        Obs::Value(v) => format!("value {v}"),
        Obs::OtherValue => "value (not the oracle's; self-checking backend)".into(),
        _ => format!("{} ({})", o.kind(), o.detail().unwrap_or("")),
    }
}

fn outcome_json(o: &Outcome) -> Value {
    match o {
        Outcome::Value(v) => json!({ "kind": "value", "value": v.to_string() }),
        Outcome::Trap(r) => json!({ "kind": "trap", "reason": r }),
        Outcome::Unbounded => json!({ "kind": "unbounded" }),
    }
}

fn obs_json(o: &Obs) -> Value {
    match o {
        Obs::Value(v) => json!({ "kind": "value", "value": v.to_string() }),
        Obs::OtherValue => {
            json!({ "kind": "value", "value": null, "self_checking": "returned a value other than the oracle's" })
        }
        _ => json!({ "kind": o.kind(), "detail": o.detail() }),
    }
}

// --------------------------------------------------------------------- cases

struct Settings {
    parens: Parens,
    gen: GenConfig,
}

struct Case {
    program: Program,
    source: String,
    oracle: Outcome,
    record: Vec<u64>,
    spans: Vec<(usize, usize)>,
}

fn make_case(mut ch: Choices, s: &Settings) -> Case {
    let program = generate(&mut ch, &s.gen);
    let source = print_program(&program, s.parens, &[]);
    let oracle = evaluate(&program);
    Case {
        program,
        source,
        oracle,
        record: ch.record,
        spans: ch.spans,
    }
}

struct Observed {
    obs: BTreeMap<String, Obs>,
    classes: BTreeMap<String, String>,
    signature: String,
}

static DIR_COUNTER: AtomicU64 = AtomicU64::new(0);

fn observe_all(backends: &[&Backend], c: &Case, s: &Settings) -> Observed {
    let dir = std::env::temp_dir().join(format!(
        "atto-program-fuzz-{}-{}",
        std::process::id(),
        DIR_COUNTER.fetch_add(1, Ordering::Relaxed)
    ));
    let _ = fs::remove_dir_all(&dir);
    let mut obs = BTreeMap::new();
    match fs::create_dir_all(&dir) {
        Err(e) => {
            for b in backends {
                obs.insert(b.name.clone(), Obs::Infra(format!("temp dir: {e}")));
            }
        }
        Ok(()) => {
            let checking = print_self_checking(&c.program, s.parens, &c.oracle);
            for b in backends {
                let o = if b.self_checking() {
                    match &checking {
                        Some(src) => b.observe(src, &c.oracle, &dir),
                        None => {
                            Obs::Infra("no self-checking variant for an unbounded program".into())
                        }
                    }
                } else {
                    b.observe(&c.source, &c.oracle, &dir)
                };
                obs.insert(b.name.clone(), o);
            }
        }
    }
    let _ = fs::remove_dir_all(&dir);
    let classes: BTreeMap<String, String> = obs
        .iter()
        .map(|(b, o)| (b.clone(), classify(&c.oracle, o)))
        .collect();
    let signature = signature_of(&classes);
    Observed {
        obs,
        classes,
        signature,
    }
}

fn sha256_hex(s: &str) -> String {
    Sha256::digest(s.as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

fn lines(s: &str) -> usize {
    s.lines().count()
}

// ----------------------------------------------------------------------- CLI

struct Args {
    seed: Option<u64>,
    count: u64,
    backends: Option<Vec<String>>,
    shrink_budget: usize,
    out: PathBuf,
    parens: Parens,
    avoid: Vec<String>,
    show: Option<String>,
    replay: Option<PathBuf>,
    quiet: bool,
    list: bool,
    fail_on_findings: bool,
}

fn parse_u64(s: &str) -> Result<u64, String> {
    let r = match s.strip_prefix("0x") {
        Some(h) => u64::from_str_radix(h, 16),
        None => s.parse(),
    };
    r.map_err(|_| format!("not a u64: {s}"))
}

fn parse_parens(s: &str) -> Result<Parens, String> {
    match s {
        "arith" => Ok(Parens::Arith),
        "full" => Ok(Parens::Full),
        _ => Err("--parens is arith or full".into()),
    }
}

fn parse_args() -> Result<Args, String> {
    let mut a = Args {
        seed: None,
        count: 100,
        backends: None,
        shrink_budget: 600,
        out: PathBuf::from("fuzz-findings"),
        parens: Parens::Arith,
        avoid: Vec::new(),
        show: None,
        replay: None,
        quiet: false,
        list: false,
        fail_on_findings: false,
    };
    let mut it = std::env::args().skip(1);
    while let Some(k) = it.next() {
        let mut v = || it.next().ok_or_else(|| format!("{k} needs a value"));
        match k.as_str() {
            "--seed" => a.seed = Some(parse_u64(&v()?)?),
            "--count" => a.count = parse_u64(&v()?)?,
            "--backends" => {
                a.backends = Some(
                    v()?.split(',')
                        .filter(|s| !s.is_empty())
                        .map(String::from)
                        .collect(),
                )
            }
            "--shrink-budget" => a.shrink_budget = parse_u64(&v()?)? as usize,
            "--out" => a.out = PathBuf::from(v()?),
            "--parens" => a.parens = parse_parens(&v()?)?,
            "--avoid" => {
                a.avoid = v()?
                    .split(',')
                    .filter(|s| !s.is_empty())
                    .map(String::from)
                    .collect()
            }
            "--show" => a.show = Some(v()?),
            "--replay" => a.replay = Some(PathBuf::from(v()?)),
            "--quiet" => a.quiet = true,
            "--list-backends" => a.list = true,
            "--fail-on-findings" => a.fail_on_findings = true,
            "-h" | "--help" => {
                println!("{}", include_str!("usage.txt"));
                std::process::exit(0);
            }
            _ => return Err(format!("unknown argument {k}")),
        }
    }
    Ok(a)
}

fn random_seed() -> u64 {
    let t = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos() as u64)
        .unwrap_or(0);
    prng::mix64(t ^ ((std::process::id() as u64) << 32))
}

fn backend_json(b: &Backend) -> Value {
    json!({ "name": b.name, "tool": b.tool, "tool_sha256": b.tool_sha256, "self_checking": b.self_checking() })
}

struct FindingMeta<'a> {
    seed: u64,
    index: u64,
    case_seed: u64,
    settings: &'a Settings,
}

fn write_finding(
    out: &Path,
    m: &FindingMeta,
    orig: (&Case, &Observed),
    shrunk: (&Case, &Observed),
    stats: &shrink::Shrunk,
    backends: &[&Backend],
) -> Result<(String, PathBuf), String> {
    let (sc, so) = shrunk;
    let id: String = sha256_hex(&so.signature).chars().take(12).collect();
    let dir = out.join(&id);
    fs::create_dir_all(&dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    let mut header = vec![
        format!("{GENERATOR_VERSION} finding {id}: {}", so.signature),
        format!("oracle: {}", show_outcome(&sc.oracle)),
    ];
    header.extend(so.obs.iter().map(|(b, o)| format!("{b}: {}", show_obs(o))));
    let write = |name: &str, text: &str| {
        fs::write(dir.join(name), text).map_err(|e| format!("{name}: {e}"))
    };
    write(
        "shrunk.atto",
        &print_program(&sc.program, m.settings.parens, &header),
    )?;
    write("original.atto", &orig.0.source)?;
    let receipt = json!({
        "schema": "atto.program-fuzz.finding.v1",
        "evidence_class": "exploratory_differential_not_parity_evidence",
        "generator": GENERATOR_VERSION,
        "implementation": "rust:tools/parity-runner/src/bin/program-fuzz",
        "signature": so.signature,
        "run_seed": m.seed.to_string(),
        "case_index": m.index,
        "case_seed": m.case_seed.to_string(),
        "parens": m.settings.parens.name(),
        "gen": { "avoid": m.settings.gen.avoid },
        "backends": backends.iter().map(|b| backend_json(b)).collect::<Vec<_>>(),
        "oracle": outcome_json(&sc.oracle),
        "observations": so.obs.iter().map(|(b, o)| (b.clone(), obs_json(o))).collect::<serde_json::Map<_, _>>(),
        "original": {
            "choices": orig.0.record.len(),
            "source_lines": lines(&orig.0.source),
            "observations": orig.1.obs.iter().map(|(b, o)| (b.clone(), obs_json(o))).collect::<serde_json::Map<_, _>>(),
        },
        "shrink": { "executed": stats.executed, "candidates": stats.candidates, "accepted": stats.accepted, "choices_after": sc.record.len() },
        "choices": sc.record,
    });
    let text = serde_json::to_string_pretty(&receipt).map_err(|e| e.to_string())? + "\n";
    write("receipt.json", &text)?;
    Ok((id, dir))
}

fn indent(src: &str) -> String {
    src.trim_end()
        .lines()
        .map(|l| format!("    {l}\n"))
        .collect()
}

/// Returns the number of distinct findings.
fn fuzz(a: &Args, backends: &[Backend]) -> Result<usize, String> {
    let settings = Settings {
        parens: a.parens,
        gen: GenConfig::with_avoid(a.avoid.clone())?,
    };
    let seed = a.seed.unwrap_or_else(random_seed);
    let refs: Vec<&Backend> = backends.iter().collect();
    let names: Vec<&str> = backends.iter().map(|b| b.name.as_str()).collect();
    println!(
        "{GENERATOR_VERSION} seed={seed} count={} backends={}",
        a.count,
        names.join(",")
    );

    let mut oracle_tally: BTreeMap<&str, u64> = BTreeMap::new();
    let mut per_backend: BTreeMap<String, BTreeMap<String, u64>> = BTreeMap::new();
    let mut findings: BTreeMap<String, (String, u64)> = BTreeMap::new();

    for i in 0..a.count {
        let cs = case_seed(seed, i);
        let c = make_case(Choices::seeded(cs), &settings);
        let key = match c.oracle {
            Outcome::Value(_) => "value",
            Outcome::Trap(_) => "trap",
            Outcome::Unbounded => "skipped",
        };
        *oracle_tally.entry(key).or_default() += 1;
        if c.oracle == Outcome::Unbounded {
            continue;
        }
        let o = observe_all(&refs, &c, &settings);
        for (b, cls) in &o.classes {
            *per_backend
                .entry(b.clone())
                .or_default()
                .entry(cls.clone())
                .or_default() += 1;
        }
        if o.signature.is_empty() {
            continue;
        }
        if let Some(f) = findings.get_mut(&o.signature) {
            f.1 += 1;
            continue;
        }

        // Shrink against only the backends in this signature, running each
        // distinct regenerated source at most once.
        let involved: Vec<&Backend> = backends
            .iter()
            .filter(|b| {
                o.classes
                    .get(&b.name)
                    .is_some_and(|c| c != "agree" && c != "infra")
            })
            .collect();
        let mut seen: HashMap<String, bool> = HashMap::new();
        let stats = shrink_choices(&c.record, &c.spans, a.shrink_budget, |cand| {
            let k = make_case(Choices::replay(cand.to_vec()), &settings);
            if k.oracle == Outcome::Unbounded {
                return Verdict {
                    interesting: None,
                    executed: false,
                };
            }
            let keep = |k: &Case| Some((k.record.clone(), k.spans.clone()));
            if let Some(&ok) = seen.get(&k.source) {
                return Verdict {
                    interesting: if ok { keep(&k) } else { None },
                    executed: false,
                };
            }
            let ok = observe_all(&involved, &k, &settings).signature == o.signature;
            seen.insert(k.source.clone(), ok);
            Verdict {
                interesting: if ok { keep(&k) } else { None },
                executed: true,
            }
        });
        let sc = make_case(Choices::replay(stats.choices.clone()), &settings);
        let so = observe_all(&refs, &sc, &settings);
        let meta = FindingMeta {
            seed,
            index: i,
            case_seed: cs,
            settings: &settings,
        };
        let (id, dir) = write_finding(&a.out, &meta, (&c, &o), (&sc, &so), &stats, &refs)?;
        println!(
            "case {i}: NEW {}\n  shrunk {} -> {} lines with {} backend runs: {}",
            o.signature,
            lines(&c.source),
            lines(&sc.source),
            stats.executed,
            dir.display()
        );
        if so.signature != o.signature {
            println!(
                "  note: the shrunk program now shows `{}` (flaky backend?)",
                so.signature
            );
        }
        if !a.quiet {
            print!("{}", indent(&sc.source));
        }
        findings.insert(o.signature.clone(), (id, 1));
    }

    println!("\noracle outcomes: {oracle_tally:?}");
    for (b, t) in &per_backend {
        println!("{b}: {t:?}");
    }
    println!("distinct findings: {}", findings.len());
    for (sig, (id, hits)) in &findings {
        println!("  {id}  x{hits}  {sig}");
    }
    fs::create_dir_all(&a.out).map_err(|e| format!("{}: {e}", a.out.display()))?;
    let summary = json!({
        "schema": "atto.program-fuzz.summary.v1",
        "evidence_class": "exploratory_differential_not_parity_evidence",
        "generator": GENERATOR_VERSION,
        "implementation": "rust:tools/parity-runner/src/bin/program-fuzz",
        "seed": seed.to_string(),
        "count": a.count,
        "parens": settings.parens.name(),
        "gen": { "avoid": settings.gen.avoid },
        "backends": refs.iter().map(|b| backend_json(b)).collect::<Vec<_>>(),
        "oracle": oracle_tally,
        "per_backend": per_backend,
        "findings": findings.iter().map(|(s, (id, hits))| json!({ "signature": s, "id": id, "hits": hits })).collect::<Vec<_>>(),
    });
    let path = a.out.join(format!("summary-{seed}.json"));
    fs::write(
        &path,
        serde_json::to_string_pretty(&summary).map_err(|e| e.to_string())? + "\n",
    )
    .map_err(|e| format!("{}: {e}", path.display()))?;
    Ok(findings.len())
}

fn replay(a: &Args, path: &Path, backends: &[Backend]) -> Result<bool, String> {
    let text = fs::read_to_string(path).map_err(|e| format!("{}: {e}", path.display()))?;
    let r: Value = serde_json::from_str(&text).map_err(|e| format!("{}: {e}", path.display()))?;
    let choices: Vec<u64> = r["choices"]
        .as_array()
        .ok_or("receipt has no choices")?
        .iter()
        .map(|v| v.as_u64().unwrap_or(0))
        .collect();
    let parens = match r["parens"].as_str() {
        Some(p) => parse_parens(p)?,
        None => a.parens,
    };
    let avoid: Vec<String> = match r["gen"]["avoid"].as_array() {
        Some(v) => v
            .iter()
            .filter_map(|s| s.as_str().map(String::from))
            .collect(),
        None => a.avoid.clone(),
    };
    let settings = Settings {
        parens,
        gen: GenConfig::with_avoid(avoid)?,
    };
    // Replay on the receipt's backends where they are available here.
    let wanted: Vec<&str> = r["backends"]
        .as_array()
        .map(|v| v.iter().filter_map(|b| b["name"].as_str()).collect())
        .unwrap_or_default();
    let refs: Vec<&Backend> = backends
        .iter()
        .filter(|b| wanted.is_empty() || wanted.contains(&b.name.as_str()))
        .collect();
    let c = make_case(Choices::replay(choices), &settings);
    let o = observe_all(&refs, &c, &settings);
    print!("{}", c.source);
    println!("oracle: {}", show_outcome(&c.oracle));
    for (b, ob) in &o.obs {
        println!("{b}: {} [{}]", show_obs(ob), o.classes[b]);
    }
    let expected = r["signature"].as_str().unwrap_or("");
    if o.signature == expected {
        println!("reproduced");
        Ok(true)
    } else {
        println!(
            "NOT reproduced (now: {})",
            if o.signature.is_empty() {
                "all agree"
            } else {
                &o.signature
            }
        );
        Ok(false)
    }
}

fn real_main() -> Result<bool, String> {
    let a = parse_args()?;
    if let Some(s) = &a.show {
        let (seed, index) = s.split_once(':').unwrap_or((s, "0"));
        let settings = Settings {
            parens: a.parens,
            gen: GenConfig::with_avoid(a.avoid.clone())?,
        };
        let c = make_case(
            Choices::seeded(case_seed(parse_u64(seed)?, parse_u64(index)?)),
            &settings,
        );
        print!("{}", c.source);
        eprintln!("oracle: {}", show_outcome(&c.oracle));
        return Ok(true);
    }
    let all = backends::discover();
    if a.list {
        for b in &all {
            println!(
                "{}\t{}\t{}",
                b.name,
                if b.self_checking() {
                    "self-checking"
                } else {
                    "full-value"
                },
                b.tool
            );
        }
        return Ok(true);
    }
    let selected = backends::select(all, a.backends.as_deref())?;
    if selected.is_empty() {
        return Err(
            "no backend available: set ATTOC, ATTO_LLVMC or ORES_PARITY_<BACKEND>_COMPILE/_RUN"
                .into(),
        );
    }
    if let Some(p) = &a.replay {
        return replay(&a, p, &selected);
    }
    let found = fuzz(&a, &selected)?;
    if found > 0 && a.fail_on_findings {
        eprintln!("program-fuzz: {found} distinct finding(s) and --fail-on-findings is set");
        return Ok(false);
    }
    Ok(true)
}

fn main() -> ExitCode {
    match real_main() {
        Ok(true) => ExitCode::SUCCESS,
        Ok(false) => ExitCode::from(1),
        Err(e) => {
            eprintln!("program-fuzz: {e}");
            ExitCode::from(2)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sha(s: &str) -> String {
        sha256_hex(s)
    }

    fn check_entry(e: &Value, mut ch: Choices, parens: Parens, cfg: &GenConfig) {
        let p = generate(&mut ch, cfg);
        let src = print_program(&p, parens, &[]);
        let rec: Vec<String> = ch.record.iter().map(u64::to_string).collect();
        let spans: Vec<String> = ch.spans.iter().map(|(a, b)| format!("{a}-{b}")).collect();
        let ctx = format!("{e}");
        if let Some(expected) = e["source"].as_str() {
            assert_eq!(src, expected, "source of {ctx}");
        }
        assert_eq!(
            ch.record.len() as u64,
            e["choices"].as_u64().unwrap(),
            "choice count of {ctx}"
        );
        assert_eq!(sha(&rec.join(",")), e["choices_sha256"], "choices of {ctx}");
        assert_eq!(sha(&spans.join(",")), e["spans_sha256"], "spans of {ctx}");
        assert_eq!(sha(&src), e["source_sha256"], "source of {ctx}");
        let oracle = match evaluate(&p) {
            Outcome::Value(v) => format!("value {v}"),
            Outcome::Trap(_) => "trap".into(),
            Outcome::Unbounded => "unbounded".into(),
        };
        assert_eq!(oracle, e["oracle"], "oracle of {ctx}");
    }

    /// The port must generate the same programs, record the same choices and
    /// spans, and compute the same oracle as the JS reference.
    #[test]
    fn matches_the_js_reference_golden_fixture() {
        let g: Value = serde_json::from_str(include_str!(
            "../../../tests/fixtures/program-fuzz-v1-golden.json"
        ))
        .unwrap();
        assert_eq!(g["generator"], GENERATOR_VERSION);
        let seeded = g["seeded"].as_array().unwrap();
        assert_eq!(seeded.len(), 250);
        for e in seeded {
            let avoid = e["avoid"]
                .as_array()
                .unwrap()
                .iter()
                .map(|s| s.as_str().unwrap().to_string())
                .collect();
            let cfg = GenConfig::with_avoid(avoid).unwrap();
            let seed: u64 = e["run_seed"].as_str().unwrap().parse().unwrap();
            let ch = Choices::seeded(case_seed(seed, e["index"].as_u64().unwrap()));
            check_entry(
                e,
                ch,
                parse_parens(e["parens"].as_str().unwrap()).unwrap(),
                &cfg,
            );
        }
        let replayed = g["replayed"].as_array().unwrap();
        assert_eq!(replayed.len(), 20);
        for e in replayed {
            let seq = e["replay"]
                .as_array()
                .unwrap()
                .iter()
                .map(|v| v.as_u64().unwrap())
                .collect();
            check_entry(
                e,
                Choices::replay(seq),
                Parens::Arith,
                &GenConfig::default(),
            );
        }
    }

    #[test]
    fn empty_choice_sequence_is_the_simplest_program() {
        let p = generate(&mut Choices::replay(vec![]), &GenConfig::default());
        assert_eq!(
            print_program(&p, Parens::Arith, &[]),
            "pub fnc main(): int {\n  return 0;\n}\n"
        );
    }

    #[test]
    fn recorded_choices_replay_to_the_same_program() {
        let cfg = GenConfig::default();
        for i in 0..50 {
            let mut ch = Choices::seeded(case_seed(11, i));
            let src = print_program(&generate(&mut ch, &cfg), Parens::Arith, &[]);
            let again = print_program(
                &generate(&mut Choices::replay(ch.record.clone()), &cfg),
                Parens::Arith,
                &[],
            );
            assert_eq!(src, again);
        }
    }

    #[test]
    fn unknown_avoid_shape_is_rejected() {
        assert!(GenConfig::with_avoid(vec!["nope".into()]).is_err());
    }

    #[test]
    fn classification_and_diagnostic_keys() {
        let v = Outcome::Value(1);
        assert_eq!(classify(&v, &Obs::Value(1)), "agree");
        assert_eq!(classify(&v, &Obs::Value(2)), "wrong_value");
        assert_eq!(classify(&v, &Obs::OtherValue), "wrong_value");
        assert_eq!(
            classify(&Outcome::Trap("x".into()), &Obs::Value(2)),
            "trap->value"
        );
        assert_eq!(
            classify(&Outcome::Trap("x".into()), &Obs::OtherValue),
            "trap->value"
        );
        assert_eq!(classify(&v, &Obs::Trap("SIGTRAP".into())), "value->trap");
        assert_eq!(classify(&v, &Obs::Infra("x".into())), "infra");
        assert_eq!(
            diag_key("/tmp/x/case.atto:4:13: E_SYNTAX: expected ')', found '?'"),
            "E_SYNTAX: expected ')', found '?'"
        );
        assert_eq!(
            diag_key("oreslang-llvmc: expected 'fi' at byte 54 [file: /tmp/a.atto]"),
            "expected 'fi' at byte N"
        );
        assert_eq!(
            diag_key("x: E_IMMUTABLE: cannot reassign val binding 'v3'"),
            "E_IMMUTABLE: cannot reassign val binding 'ID'"
        );
        assert_eq!(diag_key("E_FOOx: not a code"), "not a code");
    }

    /// The adapters must see a wrong value and a trap, or a clean run means
    /// nothing. Skipped for backends not built on this host.
    #[test]
    fn local_adapters_observe_values_traps_and_rejections() {
        let dir =
            std::env::temp_dir().join(format!("atto-program-fuzz-test-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        for b in backends::discover().iter().filter(|b| !b.self_checking()) {
            let o = |src: &str| b.observe(src, &Outcome::Unbounded, &dir);
            assert_eq!(
                o("pub fnc main(): int {\n  return 9223372036854775807 - 1;\n}\n"),
                Obs::Value(i64::MAX - 1),
                "{}",
                b.name
            );
            assert_eq!(
                o("pub fnc main(): int {\n  return 0 - 4294967296 * 3;\n}\n"),
                Obs::Value(-12884901888),
                "{}",
                b.name
            );
            assert!(
                matches!(
                    o("pub fnc main(): int {\n  return 9223372036854775807 + 1;\n}\n"),
                    Obs::Trap(_)
                ),
                "{}",
                b.name
            );
            assert!(
                matches!(
                    o("pub fnc main(): int {\n  return nope;\n}\n"),
                    Obs::Reject(_)
                ),
                "{}",
                b.name
            );
        }
        let _ = fs::remove_dir_all(&dir);
    }
}
