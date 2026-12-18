//! Finite reference model for identity forwarding of logical argument vectors.
//! Not a proof of any real compiler, package installer, OS or process launcher.
const TOKENS: [&str; 9] = [
    "", "a", "a b", " é ", "é", "e\u{301}", "--check", "--", "--out=x y",
];

type Args = Vec<&'static str>;
type Transform = fn(&[&'static str]) -> Args;

fn vectors() -> Vec<Args> {
    let mut all = vec![Vec::new()];
    let mut layer = vec![Vec::new()];
    for _ in 0..4 {
        layer = layer.iter().flat_map(|a| TOKENS.iter().map(move |&t| {
            let mut next = a.clone();
            next.push(t);
            next
        })).collect();
        all.extend(layer.iter().cloned());
    }
    all
}

fn forward(args: &[&'static str]) -> Args {
    args.to_vec()
}

#[test]
fn identity_preserves_count_order_and_exact_values() {
    let inputs = vectors();
    assert_eq!(inputs.len(), 7_381);
    let mut assertions = 0;
    for a in inputs {
        let b = forward(&a);
        assert_eq!(a, b);
        assert_eq!(a.len(), b.len());
        assert!(a.iter().zip(&b).all(|(x, y)| x == y));
        assertions += 3;
    }
    assert_eq!(assertions, 22_143);
    println!("7381 argument vectors; 22143 assertions");
}

#[test]
fn seven_defective_transformations_are_detected() {
    let mutations: [Transform; 7] = [
        |a| a.iter().copied().filter(|x| !x.is_empty()).collect(),
        |a| a.iter().map(|x| x.trim()).collect(),
        |a| a.iter().flat_map(|x| x.split_whitespace()).collect(),
        // Only the concrete normalization case in this finite domain.
        |a| a.iter().map(|&x| if x == "e\u{301}" { "é" } else { x }).collect(),
        |a| a.iter().copied().filter(|x| !x.starts_with("--")).collect(),
        |a| { let mut b = a.to_vec(); b.sort_unstable(); b },
        |a| a.iter().copied().skip(1).collect(),
    ];
    let inputs = vectors();
    for (i, mutation) in mutations.iter().enumerate() {
        assert!(inputs.iter().any(|a| mutation(a) != *a), "mutation {i}");
    }
    println!("7/7 defective transformations detected");
}
