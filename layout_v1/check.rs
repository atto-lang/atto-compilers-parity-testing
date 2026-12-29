use std::fmt::Write as _;
use std::io::{Read, Write};
use std::process::{Command, Stdio};
type Case = (u64, u64, u64);
fn cases() -> Vec<Case> {
    let mut cases = vec![];
    for k in 0..2 {
        for n in 0..=32 {
            cases.push((k, 1, n))
        }
    }
    for w in (0..11).map(|i| 1u64 << i) {
        let mut ns = vec![0, 1, 3, 5, 8, w - 1, w, w + 1, 2 * w];
        ns.sort();
        ns.dedup();
        for n in ns {
            cases.push((2, w, n))
        }
    }
    for w in 0u64..=2048 {
        if !w.is_power_of_two() || w > 1024 {
            cases.push((2, w, 1))
        }
    }
    for k in 0..3 {
        cases.push((k, 1, u64::MAX))
    }
    cases
}
fn expected((k, w, n): Case, forge: bool) -> String {
    if !w.is_power_of_two() || w > 1024 || n == u64::MAX {
        return "reject".into();
    }
    let count = [1, n, w][k as usize];
    let base = count.next_multiple_of(8);
    let end = base + 10 * count;
    let stride = if k == 1 { 0 } else { end.next_multiple_of(8) };
    let occupied = if k == 1 { end } else { stride * n.div_ceil(w) };
    let mut out = if forge {
        format!("{occupied} {} 8 {stride}", occupied.next_multiple_of(8))
    } else {
        format!("{occupied} {stride}")
    };
    for i in 0..n {
        let (tile, lane) = if k == 1 { (0, i) } else { (i / w, i % w) };
        for (start, size) in [(0, 1), (base, 8), (base + 8 * count, 2)] {
            write!(out, " {}", tile * stride + start + lane * size).unwrap()
        }
    }
    out
}
fn main() {
    let args: Vec<_> = std::env::args().collect();
    assert_eq!(args.len(), 3);
    let forge = match args[1].as_str() {
        "rust" => false,
        "forge" => true,
        _ => panic!("expected rust or forge"),
    };
    let cases = cases();
    assert_eq!(cases.len(), 2197);
    let mut input = String::new();
    let mut output = String::new();
    for &c in &cases {
        writeln!(input, "{} {} {}", c.0, c.1, c.2).unwrap();
        writeln!(output, "{}", expected(c, forge)).unwrap()
    }
    let mut child = Command::new("timeout")
        .args(["-k", "1", "--", "30"])
        .arg(&args[2])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut pipe = child.stdin.take().unwrap();
    let writer = std::thread::spawn(move || pipe.write_all(input.as_bytes()));
    let mut data = String::new();
    child
        .stdout
        .take()
        .unwrap()
        .take(output.len() as u64 + 1)
        .read_to_string(&mut data)
        .unwrap();
    assert!(child.wait().unwrap().success());
    writer.join().unwrap().unwrap();
    assert_eq!(data.lines().count(), cases.len());
    for ((case, line), target) in cases.iter().zip(data.lines()).zip(output.lines()) {
        assert!(line == target, "mismatch at {case:?}")
    }
    println!("{} cases passed", cases.len());
}
