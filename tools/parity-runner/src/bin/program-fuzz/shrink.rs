//! Shrinking over the choice sequence, not the program. Because the
//! generator accepts any sequence, every candidate is a well-typed program,
//! and one shrinker works for every construct the generator will ever grow.
//!
//! A candidate replaces the current best only if it is smaller in shortlex
//! order (shorter, then lexicographically smaller) and still interesting.
//! That order is well-founded, so shrinking always terminates.

use std::collections::HashSet;

pub fn shortlex_less(a: &[u64], b: &[u64]) -> bool {
    if a.len() != b.len() {
        return a.len() < b.len();
    }
    a < b
}

/// What a test of one candidate reports.
pub struct Verdict {
    /// The normalized record of the regenerated program when it is still
    /// interesting, with its spans.
    pub interesting: Option<(Vec<u64>, Vec<(usize, usize)>)>,
    /// Whether it cost a real backend run; cached results do not count
    /// toward the budget.
    pub executed: bool,
}

pub struct Shrunk {
    pub choices: Vec<u64>,
    pub executed: usize,
    pub candidates: usize,
    pub accepted: usize,
}

pub fn shrink_choices(
    initial: &[u64],
    spans: &[(usize, usize)],
    budget: usize,
    mut test: impl FnMut(&[u64]) -> Verdict,
) -> Shrunk {
    const MAX_CANDIDATES: usize = 50_000;
    let mut best = initial.to_vec();
    let mut best_spans = spans.to_vec();
    let (mut executed, mut candidates, mut accepted) = (0usize, 0usize, 0usize);
    let mut tried: HashSet<Vec<u64>> = HashSet::new();

    macro_rules! exhausted {
        () => {
            executed >= budget || candidates >= MAX_CANDIDATES
        };
    }
    let mut try_candidate = |cand: Vec<u64>,
                             best: &mut Vec<u64>,
                             best_spans: &mut Vec<(usize, usize)>,
                             executed: &mut usize,
                             candidates: &mut usize,
                             accepted: &mut usize|
     -> bool {
        if *executed >= budget || *candidates >= MAX_CANDIDATES || !shortlex_less(&cand, best) {
            return false;
        }
        if !tried.insert(cand.clone()) {
            return false;
        }
        *candidates += 1;
        let v = test(&cand);
        if v.executed {
            *executed += 1;
        }
        match v.interesting {
            Some((rec, sp)) if shortlex_less(&rec, best) => {
                *best = rec;
                *best_spans = sp;
                *accepted += 1;
                true
            }
            _ => false,
        }
    };
    macro_rules! attempt {
        ($cand:expr) => {
            try_candidate(
                $cand,
                &mut best,
                &mut best_spans,
                &mut executed,
                &mut candidates,
                &mut accepted,
            )
        };
    }

    let mut progress = true;
    while progress && !exhausted!() {
        progress = false;

        // 0. Structure-aware passes over the generator's spans, largest
        //    first: delete a whole element, or hoist a descendant into its
        //    place. After a success the scan resumes from the same size on
        //    the new spans.
        let mut size_cap = usize::MAX;
        let mut hit = true;
        while hit && !exhausted!() {
            hit = false;
            let mut order: Vec<(usize, usize)> = best_spans
                .iter()
                .copied()
                .filter(|(a, b)| b - a <= size_cap)
                .collect();
            order.sort_by(|x, y| (y.1 - y.0).cmp(&(x.1 - x.0)));
            for &(a, b) in &order {
                size_cap = b - a;
                let deleted = [&best[..a], &best[b..]].concat();
                if attempt!(deleted) {
                    hit = true;
                    break;
                }
                let inner: Vec<(usize, usize)> = order
                    .iter()
                    .copied()
                    .filter(|&(c, d)| c >= a && d <= b && (c != a || d != b))
                    .take(8)
                    .collect();
                for (c, d) in inner {
                    let hoisted = [&best[..a], &best[c..d], &best[b..]].concat();
                    if attempt!(hoisted) {
                        hit = true;
                        break;
                    }
                }
                if hit || exhausted!() {
                    break;
                }
            }
            if hit {
                progress = true;
            }
        }

        // 1. Delete fixed-width spans, large first, scanning from the end.
        for k in [64usize, 32, 16, 8, 4, 2, 1] {
            let mut i = best.len() as isize - k as isize;
            while i >= 0 && !exhausted!() {
                let iu = i as usize;
                if iu + k <= best.len() {
                    let cand = [&best[..iu], &best[iu + k..]].concat();
                    if attempt!(cand) {
                        progress = true;
                    }
                }
                i -= 1;
            }
        }

        // 2. Zero spans.
        for k in [8usize, 4, 2, 1] {
            let mut i = 0;
            while i + k <= best.len() && !exhausted!() {
                if best[i..i + k].iter().any(|&v| v != 0) {
                    let mut cand = best.clone();
                    cand[i..i + k].fill(0);
                    if attempt!(cand) {
                        progress = true;
                    }
                }
                i += 1;
            }
        }

        // 3. Lower single values by binary search toward 0.
        let mut i = 0;
        while i < best.len() && !exhausted!() {
            let (mut lo, mut hi) = (0u64, best[i]);
            while lo < hi && i < best.len() && !exhausted!() {
                let mid = lo + (hi - lo) / 2;
                let mut cand = best.clone();
                cand[i] = mid;
                if attempt!(cand) {
                    progress = true;
                    hi = if i < best.len() { best[i] } else { 0 };
                } else {
                    lo = mid + 1;
                }
            }
            i += 1;
        }
    }
    Shrunk {
        choices: best,
        executed,
        candidates,
        accepted,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::gen::{generate, Choices, GenConfig};
    use crate::lang::{print_program, Expr, Parens};
    use crate::prng::case_seed;

    fn has_mul(e: &Expr) -> bool {
        match e {
            Expr::Bin(crate::lang::Arith::Mul, ..) => true,
            Expr::Bin(_, a, b) | Expr::Cmp(_, a, b) => has_mul(a) || has_mul(b),
            Expr::Neg(x) | Expr::Not(x) => has_mul(x),
            Expr::Tern(c, a, b) => has_mul(c) || has_mul(a) || has_mul(b),
            Expr::Call(_, args) => args.iter().any(has_mul),
            _ => false,
        }
    }

    #[test]
    fn shortlex() {
        assert!(shortlex_less(&[9], &[0, 0]));
        assert!(shortlex_less(&[0, 1], &[0, 2]));
        assert!(!shortlex_less(&[0, 2], &[0, 2]));
    }

    #[test]
    fn reaches_the_minimal_program_for_a_synthetic_property() {
        // "Interesting": main's result contains a multiplication.
        let cfg = GenConfig::default();
        let mut shrunk = 0;
        let mut i = 0;
        while shrunk < 10 {
            let mut ch = Choices::seeded(case_seed(3, i));
            i += 1;
            let p = generate(&mut ch, &cfg);
            if !has_mul(&p.fns.last().unwrap().result) || ch.record.len() < 50 {
                continue;
            }
            let mut seen = HashSet::new();
            let res = shrink_choices(&ch.record, &ch.spans, 1000, |cand| {
                let mut c = Choices::replay(cand.to_vec());
                let q = generate(&mut c, &cfg);
                let executed = seen.insert(print_program(&q, Parens::Arith, &[]));
                let ok = has_mul(&q.fns.last().unwrap().result);
                Verdict {
                    interesting: ok.then(|| (c.record.clone(), c.spans.clone())),
                    executed,
                }
            });
            let q = generate(&mut Choices::replay(res.choices), &cfg);
            assert_eq!(
                print_program(&q, Parens::Arith, &[]),
                "pub fnc main(): int {\n  return 0 * 0;\n}\n",
                "case {}",
                i - 1
            );
            shrunk += 1;
        }
    }
}
