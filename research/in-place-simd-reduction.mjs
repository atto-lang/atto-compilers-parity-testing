// Symbolic refinement of the bounded Wasm fixed-tree in-place algorithm.
// Symbolic ordered addition is not assumed associative or commutative.
function reference(lo,hi){
  const n=hi-lo;if(n===0)return 'zero';if(n===1)return `x${lo}`;
  let cut=1;while(cut*2<n)cut*=2;
  return `(${reference(lo,lo+cut)}+${reference(lo+cut,hi)})`;
}
function verify(mutant){
  let levels=0,vectorSteps=0,scalarSteps=0,promotions=0;
  for(let rows=0;rows<=1024;rows++){
    const scratch=Array.from({length:rows},(_,i)=>`x${i}`);
    let n=rows;
    while(n>1){
      const old=scratch.slice(0,n),pairs=Math.floor(n/2);let i=0;
      const read=k=>{if(k<0||k>=n||scratch[k]!==old[k])throw Error(`read outside live or overwritten input: ${rows}/${n}/${k}`);return scratch[k];};
      const write=(k,v)=>{if(k<0||k>=pairs+n%2)throw Error('write outside next level');scratch[k]=v;};
      for(;mutant==='full_tail'?i<pairs:pairs-i>=2;i+=2){
        const a=read(2*i),b=read(2*i+1),c=read(2*i+2),d=read(2*i+3);
        write(i,`(${a}+${mutant==='wrong_shuffle'?c:b})`);
        write(i+1,`(${mutant==='wrong_shuffle'?b:c}+${d})`);vectorSteps++;
      }
      for(;i<pairs;i++){const a=read(2*i),b=read(2*i+1);write(i,`(${a}+${b})`);scalarSteps++;}
      if(n%2&&mutant!=='drop_odd'){write(pairs,read(n-1));promotions++;}
      const expected=Array.from({length:pairs},(_,j)=>`(${old[2*j]}+${old[2*j+1]})`);
      if(n%2)expected.push(old[n-1]);
      if(expected.some((x,j)=>x!==scratch[j]))throw Error(`level refinement failed: ${rows}/${n}`);
      n=pairs+n%2;levels++;
    }
    if((rows?scratch[0]:'zero')!==reference(0,rows))throw Error(`final tree mismatch: ${rows}`);
  }
  return {lengths:1025,levels,vectorSteps,scalarSteps,promotions};
}
const baseline=verify();const mutants={};
for(const m of ['full_tail','wrong_shuffle','drop_odd']){
  try{verify(m);}catch(e){mutants[m]=e.message;}
  if(!mutants[m])throw Error(`undetected mutant ${m}`);
}
console.log(JSON.stringify({baseline,mutants},null,2));
