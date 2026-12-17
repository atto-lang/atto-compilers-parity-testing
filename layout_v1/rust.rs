use atto_compiler::collection_layout_plan::{Plan, ScalarField, Storage};
use std::io::{self, BufRead};

fn main() {
    for line in io::stdin().lock().lines() {
        let line = line.unwrap();
        let mut values = line.split_whitespace();
        let layout = values.next().unwrap();
        let width: u16 = values.next().unwrap().parse().unwrap();
        let rows: u64 = values.next().unwrap().parse().unwrap();
        let storage = match layout {
            "0" => Storage::Aos,
            "1" => Storage::Soa,
            "2" => Storage::Aosoa(width),
            _ => panic!("unknown layout"),
        };
        let fields = [1,8,2].into_iter().map(|size| ScalarField { size, align: size }).collect();
        let Ok(p) = Plan::new(storage, fields, rows) else {
            println!("reject");
            continue;
        };
        assert!(rows <= 2048 && p.offset(rows, 0).is_none() && p.offset(0, 3).is_none());
        print!("{} {}", p.total_bytes(), p.row_or_block_stride());
        for i in 0..rows {
            for j in 0..3 { print!(" {}", p.offset(i, j).unwrap()); }
        }
        println!();
    }
}
