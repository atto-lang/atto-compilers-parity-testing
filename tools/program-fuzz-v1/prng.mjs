// SplitMix64: the one PRNG this tool uses, specified exactly so a seed
// replays to the same program on every host. The constants and steps follow
// Steele, Lea and Flood, "Fast splittable pseudorandom number generators"
// (OOPSLA 2014), the same function as java.util.SplittableRandom.
//
// All arithmetic is modulo 2^64 on unsigned BigInts.

const MASK = (1n << 64n) - 1n;
const GOLDEN = 0x9e3779b97f4a7c15n;

export function mix64(z) {
  z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK;
  z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK;
  return z ^ (z >> 31n);
}

export class SplitMix64 {
  constructor(seed) {
    this.state = BigInt.asUintN(64, BigInt(seed));
  }

  next() {
    this.state = (this.state + GOLDEN) & MASK;
    return mix64(this.state);
  }

  // Unbiased integer in [0, n) by rejection sampling.
  below(n) {
    n = BigInt(n);
    if (n <= 0n) throw new RangeError('below(n) needs n > 0');
    if (n === 1n) return 0n;
    const limit = (1n << 64n) - ((1n << 64n) % n);
    for (;;) {
      const x = this.next();
      if (x < limit) return x % n;
    }
  }
}

// Seed of case `index` in a run: independent of how many choices earlier
// cases consumed, so case 17 of seed S is reproducible on its own.
export function caseSeed(runSeed, index) {
  return mix64(BigInt.asUintN(64, BigInt(runSeed) + GOLDEN * BigInt(index + 1)));
}
