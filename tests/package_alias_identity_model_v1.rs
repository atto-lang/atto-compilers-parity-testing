//! Bounded reference model: singleton module compatibility requires observed identity.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Observation([u8; 4]); // version, artifact, instance, profile

fn domain() -> Vec<Option<Observation>> {
    let mut states = vec![None];
    for bits in 0..16 {
        states.push(Some(Observation([bits & 1, (bits >> 1) & 1,
            (bits >> 2) & 1, (bits >> 3) & 1])));
    }
    states
}

fn compatible(a: Option<Observation>, b: Option<Observation>) -> bool {
    matches!((a, b), (Some(x), Some(y)) if x == y)
}

#[test]
fn exact_identity_and_missing_evidence() {
    let states = domain();
    let (mut pairs, mut assertions, mut accepted) = (0, 0, 0);
    let mut caught = [false; 5];
    for (i, &a) in states.iter().enumerate() {
        for (j, &b) in states.iter().enumerate() {
            let pass = compatible(a, b);
            assert_eq!(pass, i > 0 && i == j);
            assert_eq!(pass, compatible(b, a));
            assert!(!pass || (a.is_some() && b.is_some()));
            pairs += 1;
            assertions += 3;
            accepted += usize::from(pass);
            for (k, detected) in caught.iter_mut().take(4).enumerate() {
                let mutant = matches!((a, b), (Some(x), Some(y))
                    if x.0.iter().zip(y.0).enumerate()
                        .all(|(index, (&u, v))| index == k || u == v));
                *detected |= mutant != pass;
            }
            caught[4] |= (a == b) != pass;
        }
    }
    assert_eq!((pairs, assertions, accepted), (289, 867, 16));
    assert_eq!(caught, [true; 5]);
    println!("289 pairs; 867 assertions; 16 accepted; 5/5 mutants detected");
}
