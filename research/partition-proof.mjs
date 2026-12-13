// Reference proof for overflow-safe floor partitioning. No compiler refinement.
const lines=['(set-logic QF_LIA)','(set-option :timeout 3000)','(declare-const n Int)','(declare-const q Int)','(declare-const r Int)'];
const max='18446744073709551615';
let proofs=0;
const emit=x=>lines.push(x);
const query=(constraints,bad)=>{emit('(push 1)');for(const x of constraints)emit(`(assert ${x})`);emit(`(assert ${bad})`);emit('(check-sat)');emit('(pop 1)');};
for(const p of [1,2,4,7,8,16,32]){
    const assumptions=['(<= 0 n)',`(<= n ${max})`,'(<= 0 q)','(<= 0 r)',`(< r ${p})`,`(= n (+ (* q ${p}) r))`];
    const boundary=w=>`(+ (* q ${w}) (div (* r ${w}) ${p}))`;
    for(let w=0;w<=p;w++){
        const b=boundary(w);
        query(assumptions,`(not (= ${b} (div (* n ${w}) ${p})))`);proofs++;
        query(assumptions,`(or (> (* q ${w}) ${max}) (> (* r ${w}) ${max}) (< ${b} 0) (> ${b} n))`);proofs++;
        if(w<p){query(assumptions,`(> ${b} ${boundary(w+1)})`);proofs++;}
    }
    query(assumptions,`(or (not (= ${boundary(0)} 0)) (not (= ${boundary(p)} n)))`);proofs++;
}
if(proofs!==231)throw Error(`unexpected proof count ${proofs}`);
// Witnesses: naive unsigned multiplication overflows; ignoring remainder loses rows;
// extending the exclusive end by one overlaps the next nonempty range.
query([`(= n ${max})`],`(> (* n 2) ${max})`);
query(['(= n 5)','(= q 1)','(= r 2)'],'(< (* q 3) n)');
query(['(= n 8)'],'(> (+ (div n 2) 1) (div n 2))');
console.log(lines.join('\n'));
