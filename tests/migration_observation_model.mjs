// Synthetic comparison only; no authenticated compiler or guest receipt.
// Run: node tests/migration_observation_model.mjs
function compare_observations(expected, actual) {
  const isHash = x => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x);
  for (const x of [expected, actual]) {
    if (!x || !isHash(x.source_digest) || !isHash(x.profile_digest)) throw Error('invalid identity');
    if (x.status !== 'passed' || x.executed !== true) throw Error('not executed successfully');
    if (x.kind === 'value') {
      if (typeof x.value !== 'string' || !/^(0|-?[1-9][0-9]{0,18})$/.test(x.value) ||
          BigInt(x.value) < -(1n << 63n) || BigInt(x.value) > (1n << 63n)-1n) throw Error('invalid i64 value');
    } else if (x.kind === 'diagnostic') {
      if (typeof x.code !== 'string' || !/^[a-z][a-z0-9_]{0,63}$/.test(x.code) ||
          !Number.isSafeInteger(x.start) || !Number.isSafeInteger(x.end) || x.start < 0 || x.end < x.start)
        throw Error('invalid diagnostic');
    } else throw Error('unknown observation kind');
  }
  for (const key of ['source_digest', 'profile_digest', 'kind']) if (expected[key] !== actual[key]) return false;
  return expected.kind === 'value' ? expected.value === actual.value :
    expected.code === actual.code && expected.start === actual.start && expected.end === actual.end;
}

function reference_tests() {
  const base = {source_digest:'a'.repeat(64),profile_digest:'b'.repeat(64),status:'passed',executed:true};
  const value = {...base,kind:'value',value:'9007199254740993'};
  const diagnostic = {...base,kind:'diagnostic',code:'integer_overflow',start:12,end:16};
  const checks = [
    ()=>compare_observations(value,{...value}),
    ()=>!compare_observations(value,{...value,value:'9007199254740992'}),
    ()=>!compare_observations(value,{...value,source_digest:'c'.repeat(64)}),
    ()=>compare_observations(diagnostic,{...diagnostic}),
    ()=>!compare_observations(diagnostic,{...diagnostic,end:17}),
    ()=>!compare_observations(value,diagnostic),
  ];
  for (const patch of [{executed:false},{status:'unsupported'},{value:'9223372036854775808'},{value:'-0'},{value:42}]) checks.push(()=>{
    try { compare_observations(value,{...value,...patch}); return false; } catch {return true;}
  });
  checks.forEach((check,i)=>{if(!check()) throw Error(`reference test ${i} failed`);});
  return checks.length;
}
console.log(`reference model checks: ${reference_tests()}`);
