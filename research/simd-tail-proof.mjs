// Mathematical reference for SIMD tail admission, not emitted SIMD verification.
const lines=['(set-logic QF_LIA)','(set-option :timeout 3000)',
  '(declare-const n Int)','(declare-const t Int)','(declare-const l Int)',
  '(declare-const row Int)'];
const max='18446744073709551615';
const query=(constraints,bad)=>{
  lines.push('(push 1)',...constraints.map(x=>`(assert ${x})`),`(assert ${bad})`,'(check-sat)','(pop 1)');
};
let proofs=0;
for(let w=1;w<=1024;w*=2){
  const tiles=`(+ (div n ${w}) (ite (= (mod n ${w}) 0) 0 1))`;
  const base=`(* t ${w})`, remaining=`(- n ${base})`;
  const active=`(ite (< ${remaining} ${w}) ${remaining} ${w})`;
  const index=`(+ ${base} l)`;
  const shape=['(<= 0 n)',`(<= n ${max})`];
  const tile=[...shape,'(<= 0 t)',`(< t ${tiles})`];
  const lane=[...tile,'(<= 0 l)',`(< l ${w})`];
  query(shape,`(or (< ${tiles} 0) (> ${tiles} n))`);proofs++;
  query(tile,`(or (< ${base} 0) (>= ${base} n) (> ${base} ${max}))`);proofs++;
  query(tile,`(or (< ${active} 1) (> ${active} ${w}))`);proofs++;
  query(lane,`(not (= (< l ${active}) (< ${index} n)))`);proofs++;
  query([...lane,`(< l ${active})`],`(or (< ${index} 0) (> ${index} ${max}))`);proofs++;
  query([...tile,`(< (+ t 1) ${tiles})`],`(not (= ${active} ${w}))`);proofs++;
  const rt=`(div row ${w})`, rl=`(mod row ${w})`;
  query([...shape,'(<= 0 row)','(< row n)'],`(or (< ${rt} 0) (>= ${rt} ${tiles}) (< ${rl} 0) (>= ${rl} ${w}) (not (= (+ (* ${rt} ${w}) ${rl}) row)))`);proofs++;
}
if(proofs!==77)throw Error('unexpected proof count');
// Defect witnesses: ceil via addition can overflow; full-width final mask
// admits padding; inclusive lane comparison admits first inactive lane.
query([`(= n ${max})`],`(> (+ n 1023) ${max})`);
query(['(= n 5)','(= t 1)','(= l 1)'],'(and (< l 4) (>= (+ (* t 4) l) n))');
query(['(= n 5)','(= t 1)','(= l 1)'],'(and (<= l (- n (* t 4))) (>= (+ (* t 4) l) n))');
console.log(lines.join('\n'));
