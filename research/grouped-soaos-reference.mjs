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
