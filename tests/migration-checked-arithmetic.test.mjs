import { arithmetic_vectors } from '../tools/migration-checked-arithmetic.mjs';
function verify_vectors(make) {
  const rows=make();let checks=0;const check=(ok)=>{if(!ok)throw Error('assertion failed');checks++};
  check(rows.length===374);check(new Set(rows.map(x=>x.id)).size===rows.length);
  check(JSON.stringify(rows)===JSON.stringify(make()));
  const stats={add:{return:0,overflow:0},sub:{return:0,overflow:0},mul:{return:0,overflow:0},neg:{return:0,overflow:0}};
  for(const row of rows){
    const [a,b]=row.operands.map(BigInt);
    const n=row.operator==='add'?a+b:row.operator==='sub'?a-b:row.operator==='mul'?a*b:-a;
    // Independent representability oracle: signed 64-bit roundtrip.
    const ok=BigInt.asIntN(64,n)===n;
    check(row.expected.kind===(ok?'return':'overflow'));
    check(ok?row.expected.value===String(n)&&row.expected.guest_exit===42:row.expected.guest_exit===null&&row.expected.code==='integer_overflow');
    check(row.source.includes('fnc calculate(')&&row.source.includes('pub fnc main(): int'));
    check(row.profile==='checked-i64-v1'&&row.source.startsWith('// oreslang:checked-i64-v1\n'));
    stats[row.operator][row.expected.kind]++;
  }
  for(const s of Object.values(stats))check(s.return>0&&s.overflow>0);
  check(rows.find(x=>x.id==='neg_0_0').expected.kind==='overflow');
  return {checks,stats};
}
console.log(JSON.stringify(verify_vectors(arithmetic_vectors)));
