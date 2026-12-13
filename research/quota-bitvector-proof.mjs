// Machine-level quota admission for power-of-two alignments, not allocator proof.
const out=['(set-logic QF_BV)','(set-option :timeout 3000)'];
function query(assumptions,bad){out.push('(push 1)',...assumptions.map(x=>`(assert ${x})`),`(assert ${bad})`,'(check-sat)','(pop 1)');}
let proofs=0;
for(const bits of [32,64]) {
  const x=`x${bits}`,q=`q${bits}`;
  out.push(`(declare-const ${x} (_ BitVec ${bits}))`,`(declare-const ${q} (_ BitVec ${bits}))`);
  const bv=(v,n=bits)=>`(_ bv${v} ${n})`;
  const z=v=>`((_ zero_extend 1) ${v})`;
  for(let a=1;a<=4096;a*=2) {
    const rounded=`(bvand (bvadd ${z(x)} ${bv(a-1,bits+1)}) (bvnot ${bv(a-1,bits+1)}))`;
    const budget=`(bvsub ${q} (bvurem ${q} ${bv(a)}))`;
    const masked=`(bvand ${q} (bvnot ${bv(a-1)}))`;
    query([],`(not (= ${budget} ${masked}))`);proofs++;
    query([],`(not (= (bvule ${x} ${budget}) (bvule ${rounded} ${z(q)})))`);proofs++;
    query([],`(bvugt ${budget} ${q})`);proofs++;
    // Signed nonnegative subset: the exact same unsigned comparison is valid.
    const signed=[`(bvsge ${x} ${bv(0)})`,`(bvsge ${q} ${bv(0)})`];
    query(signed,`(not (= (bvsle ${x} ${budget}) (bvule ${rounded} ${z(q)})))`);proofs++;
  }
  // A deliberately wrapped round-up can admit an impossible reservation.
  query([`(= ${x} (bvnot ${bv(0)}))`,`(= ${q} ${bv(0)})`],`(bvule (bvand (bvadd ${x} ${bv(7)}) (bvnot ${bv(7)})) ${q})`);
}
if(proofs!==104)throw Error('unexpected proof count');
console.log(out.join('\n'));
