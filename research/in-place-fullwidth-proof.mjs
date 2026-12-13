// Arithmetic obligations for sequential in-place fixed-tree compaction.
// Each vector group loads all operands before its stores. This does not
// authorize concurrent in-place workers or prove emitted machine code.
const out=['(set-logic QF_LIA)','(set-option :timeout 3000)',
  '(declare-const n Int)','(declare-const i Int)','(declare-const prior Int)',
  '(declare-const lane Int)'];
const max='18446744073709551615';
const shape=['(<= 2 n)',`(<= n ${max})`];
const p='(div n 2)',odd='(mod n 2)',next=`(+ ${p} ${odd})`;
let proofs=0;
function query(assumptions,bad){out.push('(push 1)',...assumptions.map(x=>`(assert ${x})`),`(assert ${bad})`,'(check-sat)','(pop 1)');}
function prove(assumptions,bad){query(assumptions,bad);proofs++;}
prove(shape,`(or (< ${next} 1) (>= ${next} n) (> ${next} ${max}))`);
prove(shape,`(not (= (+ ${p} (- ${next} 1)) (- n 1)))`);
prove([...shape,`(= ${odd} 1)`],`(or (< (- n 1) ${p}) (>= ${p} ${next}))`);
for(const width of [1,2,4,8]){
  const end=`(+ i ${width})`;
  const group=[...shape,'(<= 0 i)',`(<= ${end} ${p})`];
  const read=`(+ (* 2 i) lane)`,write='(+ i lane)';
  // Every input lane is live, representable and not in the prior output prefix.
  prove([...group,'(<= 0 lane)',`(< lane ${2*width})`],`(or (< ${read} i) (>= ${read} n) (> ${read} ${max}))`);
  // Prior writes at any index < i cannot alias any operand of this group.
  prove([...group,'(<= 0 prior)','(< prior i)','(<= 0 lane)',`(< lane ${2*width})`],`(= prior ${read})`);
  // Every output lane fits next level; no store touches an unconsumed operand.
  prove([...group,'(<= 0 lane)',`(< lane ${width})`],`(or (>= ${write} ${p}) (>= ${write} (* 2 ${end})) (>= ${write} ${next}))`);
  prove(group,`(or (> ${end} ${max}) (> (* 2 ${end}) n) (<= ${end} i))`);
  // With a representable byte extent, all eight bytes of every read fit.
  prove([...group,`(<= (* 8 n) ${max})`,'(<= 0 lane)',`(< lane ${2*width})`],`(or (< (* 8 ${read}) 0) (> (+ (* 8 ${read}) 8) (* 8 n)))`);
}
if(proofs!==23)throw Error('unexpected proof count');
// Counterexamples to a reversed compaction schedule, full-width tail and
// overflowing naive ceil computation. These must be SAT.
query(['(= n 8)','(= i 2)','(= prior 1)'],`(and (< prior i) (< i ${p}) (= i (* 2 prior)))`); // reverse order clobbers unconsumed pair 1
query(['(= n 3)','(= i 0)'],'(>= (+ (* 2 i) 3) n)');
query([`(= n ${max})`],`(> (+ n 1) ${max})`);
console.log(out.join('\n'));
