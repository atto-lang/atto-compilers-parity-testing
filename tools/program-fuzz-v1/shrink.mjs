// Shrinking over the choice sequence, not the program. Because the generator
// accepts any sequence, every candidate is a well-typed program, and one
// shrinker works for every construct the generator will ever grow.
//
// A candidate replaces the current best only if it is smaller in shortlex
// order (shorter, then lexicographically smaller) and still "interesting".
// That order is well-founded, so shrinking always terminates.
//
// test(choices) returns { record, spans, executed } when the regenerated
// program is still interesting, or { record: null, executed }. `spans` are
// the [start, end) ranges the generator marked for each statement,
// expression and list element (see Choices.span). `executed` says whether
// it cost a real backend run (a cached or trivially rejected candidate does
// not); only executed tests count toward the budget.

export function shortlexLess(a, b) {
  if (a.length !== b.length) return a.length < b.length;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i];
  return false;
}

export function shrinkChoices(initial, test, { spans = [], budget = 400, maxCandidates = 50_000 } = {}) {
  let best = initial.slice();
  let bestSpans = spans;
  let executed = 0;
  let candidates = 0;
  let accepted = 0;
  const exhausted = () => executed >= budget || candidates >= maxCandidates;

  const tried = new Set();
  const tryCandidate = cand => {
    if (exhausted() || !shortlexLess(cand, best)) return false;
    const key = cand.join(',');
    if (tried.has(key)) return false;
    tried.add(key);
    candidates++;
    const r = test(cand);
    if (r.executed) executed++;
    if (r.record && shortlexLess(r.record, best)) {
      best = r.record;
      bestSpans = r.spans || [];
      accepted++;
      return true;
    }
    return false;
  };

  let progress = true;
  while (progress && !exhausted()) {
    progress = false;

    // 0. Structure-aware passes over the generator's spans, largest first:
    //    delete a whole element, or hoist a descendant into its place
    //    (`a * b` becomes `b`, an `if` becomes one of its statements).
    //    Spans refer to `best`, so after a success the scan resumes from
    //    the same span size on the new spans.
    let sizeCap = Infinity;
    for (let hit = true; hit && !exhausted();) {
      hit = false;
      const order = bestSpans.filter(([a, b]) => b - a <= sizeCap).sort((x, y) => (y[1] - y[0]) - (x[1] - x[0]));
      for (const [a, b] of order) {
        sizeCap = b - a;
        if (tryCandidate([...best.slice(0, a), ...best.slice(b)])) { hit = true; break; }
        const inner = order.filter(([c, d]) => c >= a && d <= b && (c !== a || d !== b)).slice(0, 8);
        for (const [c, d] of inner) {
          if (tryCandidate([...best.slice(0, a), ...best.slice(c, d), ...best.slice(b)])) { hit = true; break; }
        }
        if (hit || exhausted()) break;
      }
      if (hit) progress = true;
    }

    // 1. Delete spans, large first, scanning from the end.
    for (const k of [64, 32, 16, 8, 4, 2, 1]) {
      for (let i = best.length - k; i >= 0 && !exhausted(); i--) {
        if (i + k > best.length) continue;
        if (tryCandidate([...best.slice(0, i), ...best.slice(i + k)])) progress = true;
      }
    }

    // 2. Zero spans.
    for (const k of [8, 4, 2, 1]) {
      for (let i = 0; i + k <= best.length && !exhausted(); i++) {
        if (best.slice(i, i + k).every(v => v === 0)) continue;
        const cand = best.slice();
        cand.fill(0, i, i + k);
        if (tryCandidate(cand)) progress = true;
      }
    }

    // 3. Lower single values by binary search toward 0.
    for (let i = 0; i < best.length && !exhausted(); i++) {
      let lo = 0;
      let hi = best[i];
      while (lo < hi && i < best.length && !exhausted()) {
        const mid = Math.floor((lo + hi) / 2);
        const cand = best.slice();
        cand[i] = mid;
        if (tryCandidate(cand)) {
          progress = true;
          hi = i < best.length ? best[i] : 0;
        } else {
          lo = mid + 1;
        }
      }
    }
  }
  return { choices: best, executed, candidates, accepted };
}
