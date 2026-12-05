//! Reference model of a restricted portable scalar guest comparison profile.
//! Not an OS specification: the supported native observation is a normal,
//! 8-bit process exit; signals, missing evidence and traps are excluded.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Native { Exit(u8), Signal, Missing }
fn equivalent(wasm: Option<i64>, native: Native) -> bool {
    match (wasm, native) {
        (Some(value), Native::Exit(status)) => u8::try_from(value).ok() == Some(status),
        _ => false,
    }
}
#[test]
fn bounded_exact_domain_and_mutants() {
    let mut accepted = 0usize;
    let mut checks = 0usize;
    let mut caught = [false; 4];
    for value in i16::MIN..=i16::MAX {
        let value = i64::from(value);
        for status in 0..=255u8 {
            let observed = equivalent(Some(value), Native::Exit(status));
            let expected = value == i64::from(status);
            assert_eq!(observed, expected);
            checks += 1;
            accepted += usize::from(observed);
            caught[0] |= (value as u8 == status) != observed;
            caught[1] |= (value.clamp(0, 255) as u8 == status) != observed;
        }
        for native in [Native::Signal, Native::Missing] {
            assert!(!equivalent(Some(value), native));
            checks += 1;
            caught[2] |= !equivalent(Some(value), native);
        }
    }
    for status in 0..=255u8 {
        assert!(!equivalent(None, Native::Exit(status)));
        checks += 1;
        caught[3] |= !equivalent(None, Native::Exit(status));
    }
    assert!(!equivalent(None, Native::Signal));
    assert!(!equivalent(None, Native::Missing));
    checks += 2;
    assert_eq!(accepted, 256);
    assert_eq!(checks, 16_908_546);
    assert_eq!(caught, [true; 4]);
    println!("{checks} comparisons; {accepted} accepted; 4/4 defective gates detected");
}
