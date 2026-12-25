//! SplitMix64: the one PRNG the fuzzer uses, specified exactly so a seed
//! replays to the same program on every host and in every implementation
//! (the JS reference in tools/program-fuzz-v1 included). Constants and steps
//! follow Steele, Lea and Flood, "Fast splittable pseudorandom number
//! generators" (OOPSLA 2014), the function behind java.util.SplittableRandom.

pub const GOLDEN: u64 = 0x9e37_79b9_7f4a_7c15;

pub fn mix64(mut z: u64) -> u64 {
    z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    z ^ (z >> 31)
}

pub struct SplitMix64 {
    state: u64,
}

impl SplitMix64 {
    pub fn new(seed: u64) -> Self {
        Self { state: seed }
    }

    pub fn next_u64(&mut self) -> u64 {
        self.state = self.state.wrapping_add(GOLDEN);
        mix64(self.state)
    }

    /// Unbiased integer in [0, n) by rejection sampling. n must be > 0.
    pub fn below(&mut self, n: u64) -> u64 {
        assert!(n > 0, "below(n) needs n > 0");
        if n == 1 {
            return 0;
        }
        let span = 1u128 << 64;
        let limit = span - (span % n as u128);
        loop {
            let x = self.next_u64() as u128;
            if x < limit {
                return (x % n as u128) as u64;
            }
        }
    }
}

/// Seed of case `index` in a run: independent of how many choices earlier
/// cases consumed, so one case is reproducible on its own.
pub fn case_seed(run_seed: u64, index: u64) -> u64 {
    mix64(run_seed.wrapping_add(GOLDEN.wrapping_mul(index.wrapping_add(1))))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn published_vector_for_seed_1234567() {
        let mut r = SplitMix64::new(1_234_567);
        let got: Vec<u64> = (0..5).map(|_| r.next_u64()).collect();
        assert_eq!(
            got,
            [
                6_457_827_717_110_365_317,
                3_203_168_211_198_807_973,
                9_817_491_932_198_370_423,
                4_593_380_528_125_082_431,
                16_408_922_859_458_223_821,
            ]
        );
    }

    #[test]
    fn below_stays_in_range() {
        let mut r = SplitMix64::new(3);
        for n in [1u64, 2, 3, 7, 1 << 31, 1 << 32, u64::MAX] {
            for _ in 0..100 {
                assert!(r.below(n) < n);
            }
        }
    }
}
