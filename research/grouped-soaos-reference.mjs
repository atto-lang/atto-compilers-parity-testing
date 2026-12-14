// Research-only bounded grouped SoAoS geometry model; not compiler or device evidence.
// Run: node research/grouped-soaos-reference.mjs
// Fixed mixed-width schema; all unordered partitions with declaration-order groups/fields.
// No overflow, dynamic ownership, ABI, migration, or arbitrary-schema claim.
function verify() {
 const align=(n,a)=>Math.ceil(n/a)*a;
 const fields=[{size:1,align:1},{size:8,align:8},{size:2,align:2},{size:4,align:4}];
 const partitions=[];
 function gen(i,groups){if(i===fields.length){partitions.push(groups.map(g=>g.slice()));return;} for(const g of groups){g.push(i);gen(i+1,groups);g.pop();}groups.push([i]);gen(i+1,groups);groups.pop();}
 gen(0,[]);
 function plan(n,groups){let total=0;const map=[];for(const group of groups){const a=Math.max(...group.map(f=>fields[f].align));let stride=0;const offsets={};for(const f of group){stride=align(stride,fields[f].align);offsets[f]=stride;stride+=fields[f].size;}stride=align(stride,a);total=align(total,a);for(const f of group)map[f]={base:total+offsets[f],stride};total+=n*stride;}return {bytes:total,map};}
 let cases=0,intervals=0;
 for(const groups of partitions)for(const n of [0,1,2,3,5,8,15,16,17,31,32,33,65,127]){
  const {bytes,map}=plan(n,groups),ranges=[];
  for(let i=0;i<n;i++)for(let f=0;f<fields.length;f++){const lo=map[f].base+i*map[f].stride,hi=lo+fields[f].size;if(lo%fields[f].align||lo<0||hi>bytes)throw Error("alignment/bounds");ranges.push([lo,hi,i,f]);}
  ranges.sort((a,b)=>a[0]-b[0]);
  for(let j=1;j<ranges.length;j++)if(ranges[j-1][1]>ranges[j][0])throw Error("overlap");
  const buf=new Uint8Array(bytes);for(const [lo,hi,i,f] of ranges)for(let b=lo;b<hi;b++)buf[b]=(i*17+f*29+b-lo+1)%256;
  for(const [lo,hi,i,f] of ranges)for(let b=lo;b<hi;b++)if(buf[b]!==((i*17+f*29+b-lo+1)%256))throw Error("roundtrip");
  cases++;intervals+=ranges.length;
 }
 if(partitions.length!==15||cases!==210||intervals!==21300)throw Error("coverage");
 return {partitions:partitions.length,cases,intervals};
}
console.log(JSON.stringify(verify()));

// Bounded checked geometry: all group and member orders; 32/64-bit address budgets.
// BigInt is the mathematical oracle, not a backend address arithmetic implementation.
function verifyChecked(){
 const fields=[1n,8n,2n,4n], MAX32=(1n<<32n)-1n, MAX64=(1n<<64n)-1n;
 function plan(n,groups,max){
  if(typeof n!=="bigint"||n<0n||n>max||!Array.isArray(groups)||!groups.length)throw Error("invalid geometry");
  const seen=new Set();
  for(const g of groups){if(!Array.isArray(g)||!g.length)throw Error("empty group");for(const f of g){if(!Number.isInteger(f)||f<0||f>=fields.length||seen.has(f))throw Error("invalid partition");seen.add(f);}}
  if(seen.size!==fields.length)throw Error("missing field");
  function check(v){if(v<0n||v>max)throw Error("address overflow");return v;}
  const add=(a,b)=>check(a+b),mul=(a,b)=>check(a*b),align=(a,b)=>add(a,(b-a%b)%b);
  let bytes=0n;const map=[];
  for(const g of groups){const a=g.reduce((a,f)=>fields[f]>a?fields[f]:a,1n);let stride=0n;const offsets=[];
   for(const f of g){stride=align(stride,fields[f]);offsets[f]=stride;stride=add(stride,fields[f]);}
   stride=align(stride,a);bytes=align(bytes,a);const base=bytes;bytes=add(bytes,mul(n,stride));
   for(const f of g)map[f]={base,offset:offsets[f],stride};
  }
  function cell(i,f){if(typeof i!=="bigint"||i<0n||i>=n||!Number.isInteger(f)||!map[f])throw Error("invalid cell");const m=map[f],lo=add(add(m.base,mul(i,m.stride)),m.offset),hi=add(lo,fields[f]);if(hi>bytes)throw Error("bounds");return [lo,hi];}
  return {bytes,cell};
 }
 const partitions=[];function gen(i,groups){if(i===fields.length){partitions.push(groups.map(g=>g.slice()));return;}for(const g of groups){g.push(i);gen(i+1,groups);g.pop();}groups.push([i]);gen(i+1,groups);groups.pop();}gen(0,[]);
 function permute(a){if(!a.length)return [[]];return a.flatMap((v,i)=>permute(a.filter((_,j)=>i!==j)).map(p=>[v,...p]));}
 const ordered=partitions.flatMap(gs=>permute(gs).flatMap(order=>order.reduce((acc,g)=>acc.flatMap(p=>permute(g).map(q=>[...p,q])),[[]])));
 let cases=0, intervals=0, rejected=0, boundaries=0, mutations=0;
 function require(v,msg){if(!v)throw Error(msg);}
 function reject(fn){let failed=false;try{fn();}catch(e){failed=true;}require(failed,"negative accepted");rejected++;}
 function validate(ranges,bytes){const sorted=ranges.slice().sort((a,b)=>a.lo<b.lo?-1:a.lo>b.lo?1:0);for(let j=0;j<sorted.length;j++){const r=sorted[j];require(r.lo>=0n&&r.hi<=bytes&&r.lo%fields[r.f]===0n&&r.hi-r.lo===fields[r.f],"invalid interval");if(j)require(sorted[j-1].hi<=r.lo,"overlap");}}
 for(const groups of ordered)for(const n of [0n,1n,2n,3n,7n,8n,9n,17n,33n]){
   const p=plan(n,groups,MAX32),ranges=[];
   for(let i=0n;i<n;i++)for(let f=0;f<fields.length;f++){const [lo,hi]=p.cell(i,f);ranges.push({lo,hi,f});}
   validate(ranges,p.bytes);cases++;intervals+=ranges.length;
   reject(()=>p.cell(n,0));reject(()=>p.cell(-1n,0));reject(()=>p.cell(0n,4));
 }
 for(const groups of ordered)for(const max of [MAX32,MAX64]){
   let lo=0n,hi=max;while(lo<hi){const mid=(lo+hi+1n)/2n;try{plan(mid,groups,max);lo=mid;}catch(e){hi=mid-1n;}}
   const p=plan(lo,groups,max);require(lo>0n,"no capacity");
   for(let f=0;f<fields.length;f++){const [a,b]=p.cell(lo-1n,f);require(a%fields[f]===0n&&b<=p.bytes,"boundary");}
   reject(()=>plan(lo+1n,groups,max));boundaries++;
 }
 for(const groups of [[],[[]],[[0,1,2]],[[0,1],[1,2,3]],[[0,1,2,3,4]],[[0,1,2,1.5]]])reject(()=>plan(1n,groups,MAX32));
 reject(()=>plan(-1n,[[0,1,2,3]],MAX32));reject(()=>plan(1,[[0,1,2,3]],MAX32));
 const p=plan(2n,[[0,1,2,3]],MAX32),rs=[];for(let i=0n;i<2n;i++)for(let f=0;f<4;f++){const [lo,hi]=p.cell(i,f);rs.push({lo,hi,f});}
 for(const change of [r=>{r[1].lo+=1n;r[1].hi+=1n;},r=>{r[4].lo=r[0].lo;r[4].hi=r[0].hi;},r=>{r[7].lo=p.bytes;r[7].hi=p.bytes+4n;},r=>{r[0].hi+=1n;}]){const copy=rs.map(r=>({...r}));change(copy);reject(()=>validate(copy,p.bytes));mutations++;}
 return {orderedPartitions:ordered.length,cases,intervals,boundaries,rejected,mutations};
}
console.log(JSON.stringify(verifyChecked()));
