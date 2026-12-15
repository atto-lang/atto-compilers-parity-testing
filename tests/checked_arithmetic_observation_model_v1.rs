//! Bounded signed i8 reference refinement. Not a proof of any backend's lowering.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum Result8 { Value(i8), Overflow, DivisionByZero }
#[derive(Clone, Copy)]
enum Op { Add, Sub, Mul, Div }
fn reference(op: Op, a: i8, b: i8) -> Result8 {
    let (a,b) = (i16::from(a),i16::from(b));
    let n = match op {
        Op::Add => a+b, Op::Sub => a-b, Op::Mul => a*b,
        Op::Div => if b==0 { return Result8::DivisionByZero } else { a/b },
    };
    match i8::try_from(n) { Ok(v)=>Result8::Value(v), Err(_)=>Result8::Overflow }
}
fn checked(op: Op, a: i8, b: i8) -> Result8 {
    let result = match op {
        Op::Add=>a.checked_add(b), Op::Sub=>a.checked_sub(b), Op::Mul=>a.checked_mul(b),
        Op::Div=>if b==0 { return Result8::DivisionByZero } else { a.checked_div(b) },
    };
    result.map_or(Result8::Overflow, Result8::Value)
}
#[test]
fn all_pairs_and_negative_controls() {
    let mut checked_count=0usize;
    let mut counts=[0usize;3];
    let mut caught=[false;4];
    for a in i8::MIN..=i8::MAX {
        for b in i8::MIN..=i8::MAX {
            for op in [Op::Add,Op::Sub,Op::Mul,Op::Div] {
                let expected=reference(op,a,b);
                assert_eq!(checked(op,a,b),expected);
                checked_count+=1;
                counts[match expected { Result8::Value(_)=>0,Result8::Overflow=>1,Result8::DivisionByZero=>2 }]+=1;
                let wrap=match op {
                    Op::Add=>Some(a.wrapping_add(b)), Op::Sub=>Some(a.wrapping_sub(b)),
                    Op::Mul=>Some(a.wrapping_mul(b)), Op::Div=>None,
                };
                if let Some(v)=wrap { caught[0]|=Result8::Value(v)!=expected; }
                if matches!(op,Op::Add) { caught[1]|=Result8::Value(a.saturating_add(b))!=expected; }
                if matches!(op,Op::Div) && b==0 { caught[2]|=Result8::Overflow!=expected; }
                if matches!(op,Op::Div) && a==i8::MIN && b == -1 { caught[3]|=Result8::Value(i8::MIN)!=expected; }
            }
        }
    }
    assert_eq!(checked_count,262_144);
    assert_eq!(counts.iter().sum::<usize>(),checked_count);
    assert_eq!(caught,[true;4]);
    println!("{checked_count} comparisons; value/overflow/zero={counts:?}; 4/4 defective models detected");
}
