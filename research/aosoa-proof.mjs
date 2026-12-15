// SMT-LIB for mixed-width u8/i64/u16 AoSoA reference geometry.
// Run: node aosoa-proof.mjs | z3 -in -smt2
const lines=['(set-logic QF_LIA)','(set-option :timeout 3000)',...['n','t','q','p','r','s','a','b','k'].map(v=>`(declare-const ${v} Int)`)];
const emit=x=>lines.push(x), and=xs=>`(and ${xs.join(' ')})`, or=xs=>`(or ${xs.join(' ')})`;
const query=x=>{emit('(push 1)');emit(`(assert ${x})`);emit('(check-sat)');emit('(pop 1)');};
const round=(n,a)=>Math.ceil(n/a)*a;
for(let w=1;w<=1024;w*=2){
 const sizes=[1,8,2], offsets=[0,round(w,8),0];offsets[2]=round(offsets[1]+8*w,2);
 const stride=round(offsets[2]+2*w,8), cap=`(* ${w} t)`;
 const local=(f,x)=>`(+ ${offsets[f]} (* ${sizes[f]} ${x}))`;
 const end=(f,x)=>`(+ ${local(f,x)} ${sizes[f]})`;
 const lane=x=>and([`(<= 0 ${x})`,`(< ${x} ${w})`]);
 // Alignment follows by divisibility of all affine coefficients.
 for(let f=0;f<3;f++)if(stride%sizes[f]||offsets[f]%sizes[f])throw Error('misaligned coefficient');
 // Ceil tile count entails exact tail bound.
 query(and(['(<= 0 n)','(<= 0 t)',`(<= n ${cap})`,`(< (* ${w} (- t 1)) n)`,`(>= (- ${cap} n) ${w})`]));
 // Row indices strictly increase across distinct ordered tiles.
 query(and([lane('r'),lane('s'),'(< q p)',`(>= (+ (* ${w} q) r) (+ (* ${w} p) s))`]));
 // Same tile: row uniqueness follows directly from lane identity.
 query(and(['(not (= r s))',`(= (+ (* ${w} q) r) (+ (* ${w} q) s))`]));
 // All field intervals fit inside one tile.
 query(and([lane('r'),or(sizes.map((z,f)=>`(or (< ${local(f,'r')} 0) (> ${end(f,'r')} ${stride}))`))]));
 // Distinct ordered lanes in a field cannot overlap.
 query(and([lane('r'),lane('s'),'(< r s)',or(sizes.map((z,f)=>`(> ${end(f,'r')} ${local(f,'s')})`))]));
 // Distinct field columns inside the same tile cannot overlap.
 const cross=[];for(let f=0;f<3;f++)for(let g=f+1;g<3;g++)cross.push(`(> ${end(f,'r')} ${local(g,'s')})`);
 query(and([lane('r'),lane('s'),or(cross)]));
 // Tile intervals do not overlap: a is an exclusive cell end, b a cell start.
 query(and(['(<= 0 q)','(< q p)','(<= 0 a)',`(<= a ${stride})`,'(<= 0 b)',`(> (+ (* ${stride} q) a) (+ (* ${stride} p) b))`]));
 // Live row index implies its tile lies inside the allocated tile count.
 query(and(['(<= 0 n)','(<= 0 t)',`(<= n ${cap})`,'(<= 0 q)',lane('r'),`(< (+ (* ${w} q) r) n)`,'(>= q t)']));
}
// Concrete defect witnesses: floor tile count, overlapping field start, wrong field stride.
query('(and (= n 5) (= t 1) (< (* 4 t) n))');
query('(and (= r 0) (= s 0) (< r (+ (* 8 s) 8)) (< (* 8 s) (+ r 1)))');
query('(and (= r 1) (= k 1) (< (* 8 k) (+ 8 r)) (< (+ 8 r) (* 8 (+ k 1))))');
console.log(lines.join('\n'));
