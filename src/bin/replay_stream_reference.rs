//! Verify the exact shared reference; never certify guest execution.
use serde_json::{json, Value};
use std::collections::BTreeSet;
use std::fs;
use std::path::Path;
use std::process::{Command, Output};

const PINS: [(&str, &str, Option<(usize, usize)>); 9] = [
    ("ReplayAckOrder.smt2", "65e65999bb4509a694942c3fa8371f02d0caec2f", Some((5, 2))),
    ("ReplayWindowTransitions.smt2", "946b4ef3c6d2410c47010c6318a09c68df4544b0", Some((9, 4))),
    ("ReplayIndexDomain.smt2", "5f631876462079c46e44f85ff243d93bfbc3490f", Some((4, 2))),
    ("ReplayStorageExtent.smt2", "cb540c991613ee2790c1f4cf2511f1e793206c59", Some((5, 3))),
    ("ReplayAppendTransaction.smt2", "d6fd4410704d07abcfe2a5d903f895f7368e3668", Some((6, 4))),
    ("ReplayBoundedCommit.smt2", "ee7d27d5e10bc6aa9e61c4eb68fd5c451d90ebaa", Some((7, 5))),
    ("expected-receipts.txt", "38764f123ff2f3e651c63278391a6279909aea20", None),
    ("native-replay-stream-contract.atto", "c38dde38a38d061f31b1455568e9162d5703022b", None),
    ("replay_stream.atto", "d223d1ac27c0684214173a8d87429f5aae5484ec", None),
];

fn require(ok: bool, reason: &str) -> Result<(), String> {
    if ok { Ok(()) } else { Err(reason.to_owned()) }
}

fn manifest(m: &Value) -> Result<(), String> {
    require(m["schema_version"].as_u64() == Some(1)
        && m["scope"].as_str() == Some("REFERENCE_ONLY_NOT_GUEST_CERTIFICATION"), "wrong scope")?;
    require(m["receipt_count"].as_u64() == Some(80)
        && m["terminal"].as_str() == Some("REPLAY-CONTRACT-DONE"), "wrong receipt contract")?;
    require(m["logical_capacity_max"].as_u64() == Some(2097152)
        && m["chunk_max"].as_u64() == Some(65536), "wrong payload bounds")?;
    let items = m["files"].as_array().ok_or("missing inventory")?;
    require(items.len() == PINS.len(), "wrong inventory size")?;
    let mut seen = BTreeSet::new();
    for item in items {
        let name = item["name"].as_str().ok_or("missing file name")?;
        require(seen.insert(name), "duplicate inventory name")?;
        let (_, pin, expected) = PINS.iter().find(|p| p.0 == name).ok_or("unknown inventory name")?;
        require(item["git_blob_sha1"].as_str() == Some(*pin), "wrong blob pin")?;
        match expected {
            Some((u, s)) => require(item["expected"] == json!({"unsat": u, "sat": s}), "wrong solver contract")?,
            None => require(item.get("expected").is_none(), "unexpected solver contract")?,
        }
    }
    Ok(())
}

fn receipt_text(source: &str) -> Result<String, String> {
    let mut seen = BTreeSet::new();
    let mut output = String::new();
    for line in source.lines() {
        if let Some((_, label)) = line.trim_end().strip_suffix("\");").and_then(|s| s.rsplit_once(", \"")) {
            require(!label.is_empty() && label.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-'), "bad receipt label")?;
            require(seen.insert(label), "duplicate receipt label")?;
            output.push_str("REPLAY-PASS|");
            output.push_str(label);
            output.push('\n');
        }
    }
    require(seen.len() == 80, "wrong source label count")?;
    output.push_str("REPLAY-CONTRACT-DONE\n");
    Ok(output)
}

fn checked(output: Output, label: &str) -> Result<Vec<u8>, String> {
    require(output.status.success() && output.stderr.is_empty(),
        &format!("{label}: status={}, stderr={}", output.status, String::from_utf8_lossy(&output.stderr)))?;
    Ok(output.stdout)
}

fn transcript(u: usize, s: usize, actual: &[u8]) -> Result<(), String> {
    let expected = "unsat\n".repeat(u) + &"sat\n".repeat(s);
    require(actual == expected.as_bytes(), "wrong solver transcript")
}

fn verify(root: &Path) -> Result<(), String> {
    let m: Value = serde_json::from_slice(&fs::read(root.join("manifest.json")).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())?;
    manifest(&m)?;
    let mut total = (0, 0);
    // Check all file pins before any solver invocation. The path set is closed,
    // and hash-object operates on raw bytes without clean/smudge filters.
    for (name, pin, _) in PINS {
        let path = root.join(name);
        require(fs::symlink_metadata(&path).map_err(|e| e.to_string())?.file_type().is_file(), "non-regular fixture")?;
        let hash = checked(Command::new("git").args(["hash-object", "--no-filters", "--"]).arg(&path)
            .output().map_err(|e| e.to_string())?, name)?;
        require(hash == format!("{pin}\n").as_bytes(), &format!("wrong blob: {name}"))?;
    }
    for (name, _, expected) in PINS {
        if let Some((u, s)) = expected {
            let output = checked(Command::new("timeout").args(["--kill-after=2s", "30s", "z3", "-smt2"])
                .arg(root.join(name)).output().map_err(|e| e.to_string())?, name)?;
            transcript(u, s, &output).map_err(|e| format!("{name}: {e}"))?;
            total.0 += u;
            total.1 += s;
            println!("{name} unsat={u} sat={s}");
        }
    }
    let source = fs::read_to_string(root.join("native-replay-stream-contract.atto")).map_err(|e| e.to_string())?;
    let expected = receipt_text(&source)?;
    require(fs::read(root.join("expected-receipts.txt")).map_err(|e| e.to_string())? == expected.as_bytes(), "wrong receipt order")?;
    require(total == (36, 20), "wrong total")?;
    println!("REPLAY_REFERENCE_PASS unsat=36 sat=20 receipts=80 guest_executed=0");
    Ok(())
}

fn main() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("contracts/replay-stream-v1");
    if let Err(error) = verify(&root) {
        eprintln!("REPLAY_REFERENCE_FAIL {error}");
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exact_manifest_and_mutations() {
        let m: Value = serde_json::from_str(include_str!("../../contracts/replay-stream-v1/manifest.json")).unwrap();
        assert!(manifest(&m).is_ok());
        let mut bad = m.clone();
        bad["scope"] = json!("GUEST_CERTIFIED");
        assert!(manifest(&bad).is_err());
        let mut bad = m.clone();
        bad["files"][0]["expected"]["unsat"] = json!(4);
        assert!(manifest(&bad).is_err());
        let mut bad = m.clone();
        bad["files"][0] = bad["files"][1].clone();
        assert!(manifest(&bad).is_err());
        let mut bad = m;
        bad["files"][0]["name"] = json!("../wrong.smt2");
        assert!(manifest(&bad).is_err());
    }

    #[test]
    fn exact_receipts_and_mutations() {
        let source = include_str!("../../contracts/replay-stream-v1/native-replay-stream-contract.atto");
        let oracle = include_str!("../../contracts/replay-stream-v1/expected-receipts.txt");
        assert_eq!(receipt_text(source).unwrap(), oracle);
        assert!(receipt_text(&source.replace("\"generation\");", "\"capacity\");")).is_err());
        assert!(receipt_text(&source.replace("\"capacity\");", "\"invalid!label\");")).is_err());
        assert_ne!(receipt_text(&source.replace("\"capacity\");", "\"other-capacity\");")).unwrap(), oracle);
    }

    #[test]
    fn solver_transcript_fails_closed() {
        assert!(transcript(2, 1, b"unsat\nunsat\nsat\n").is_ok());
        for bad in [b"unsat\nsat\n".as_slice(), b"sat\nunsat\nunsat\n", b"unsat\nunknown\nsat\n", b"unsat\nunsat\nsat\nsat\n", b"unsat\nunsat\nsat"] {
            assert!(transcript(2, 1, bad).is_err());
        }
    }
}
