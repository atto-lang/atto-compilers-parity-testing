//! Finite reference model of exact CLI observation equivalence.
//! Missing observations are not certificates, even when both are absent.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
struct Observation([u8; 5]); // status, stdout, stderr, artifact, effects

fn domain() -> Vec<Option<Observation>> {
    let mut values = vec![None];
    for status in 0..2 {
        for stdout in 0..2 {
            for stderr in 0..2 {
                for artifact in 0..4 {
                    for effects in 0..2 {
                        values.push(Some(Observation([status, stdout, stderr, artifact, effects])));
                    }
                }
            }
        }
    }
    values
}

fn equivalent(a: Option<Observation>, b: Option<Observation>) -> bool {
    matches!((a, b), (Some(x), Some(y)) if x == y)
}

#[test]
fn exhaustive_observation_pairs() {
    let observations = domain();
    assert_eq!(observations.len(), 65);
    let mut pairs = 0;
    let mut assertions = 0;
    let mut accepted = 0;
    for (i, &a) in observations.iter().enumerate() {
        for (j, &b) in observations.iter().enumerate() {
            let pass = equivalent(a, b);
            assert_eq!(pass, i > 0 && i == j);
            assert_eq!(pass, equivalent(b, a));
            assert!(!pass || (a.is_some() && b.is_some()));
            assert!(a.is_some() && b.is_some() || !pass);
            pairs += 1;
            assertions += 4;
            accepted += usize::from(pass);
        }
    }
    assert_eq!((pairs, assertions, accepted), (4225, 16900, 64));
    println!("4225 pairs; 16900 assertions; 64 accepted");
}

#[test]
fn detect_missing_dimensions_and_absent_evidence() {
    let observations = domain();
    let mut caught = [false; 7];
    for &a in &observations {
        for &b in &observations {
            let correct = equivalent(a, b);
            for (i, flag) in caught.iter_mut().take(5).enumerate() {
                let defective = matches!((a, b), (Some(x), Some(y))
                    if x.0.iter().zip(y.0).enumerate()
                        .all(|(j, (&u, v))| j == i || u == v));
                *flag |= defective != correct;
            }
            caught[5] |= (a == b) != correct;
            caught[6] |= (a.is_none() || b.is_none() || correct) != correct;
        }
    }
    assert_eq!(caught, [true; 7]);
    println!("7/7 defective equivalence gates detected");
}
