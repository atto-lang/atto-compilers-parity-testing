// Mathematical allocation-policy reference, not a normative quota choice.
// The occupied extent and hypothetical aligned reservation are distinct.
const out=['(set-logic QF_LIA)','(set-option :timeout 3000)',
  '(declare-const x Int)','(declare-const quota Int)','(declare-const candidate Int)'];
let proofs=0;
function query(assumptions,bad){
  out.push('(push 1)',...assumptions.map(x=>`(assert ${x})`),`(assert ${bad})`,'(check-sat)','(pop 1)');
}
function prove(assumptions,bad){query(assumptions,bad);proofs++;}
for(const bits of [63,64]){
  const max=((1n<<BigInt(bits))-1n).toString();
  const domain=['(<= 0 x)',`(<= x ${max})`,'(<= 0 quota)',`(<= quota ${max})`];
  for(let a=1;a<=4096;a*=2){
    const r=`(+ x (mod (- ${a} (mod x ${a})) ${a}))`;
    const ceil=`(ite (= x 0) 0 (* ${a} (+ (div (- x 1) ${a}) 1)))`;
    const roundedQuota=`(- quota (mod quota ${a}))`;
    const limit=`(- ${max} (mod ${max} ${a}))`;
    prove(domain,`(not (= ${r} ${ceil}))`);
    prove(domain,`(or (< ${r} x) (>= (- ${r} x) ${a}) (not (= (mod ${r} ${a}) 0)))`);
    prove([...domain,'(>= candidate x)',`(= (mod candidate ${a}) 0)`],`(< candidate ${r})`);
    prove(domain,`(not (= (<= ${r} ${max}) (<= x ${limit})))`);
    prove(domain,`(not (= (<= ${r} quota) (<= x ${roundedQuota})))`);
    // Corollary uses the quota equivalence discharged in the preceding query.
    prove([...domain,`(= (<= ${r} quota) (<= x ${roundedQuota}))`],`(not (= (and (<= x quota) (> ${r} quota)) (and (<= x quota) (> x ${roundedQuota}))))`);
  }
}
if(proofs!==156)throw Error('unexpected proof count');
// Intentional defect witnesses: same occupied extent but different quota verdict,
// naive addition overflow at max, and an unconditional trailing byte on aligned input.
query(['(= x 9)','(= quota 9)'],'(and (<= x quota) (> (+ x (mod (- 8 (mod x 8)) 8)) quota))');
query(['(= x 18446744073709551615)'],'(> (+ x 7) 18446744073709551615)');
query(['(= x 8)','(= quota 8)'],'(> (+ x (- 8 (mod x 8))) quota)');
console.log(out.join('\n'));
