// Shared independent corpus validator; no guest or CI attestation.
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
function verify(c){
 const req=(ok,m)=>{if(!ok)throw Error(m)};
 const min=-(1n<<63n),max=(1n<<63n)-1n,edges=[min,-1n,0n,1n,2n,max];
 req(c.schema==="atto.research-lazy-division.v1","schema");
 req(c.source==="// oreslang:checked-i64-v1\npub fnc choose(int flag, int a, int b): int { return flag eq 0 ? 42 : a / b; }\npub fnc main(): int { return 0; }\n","canonical source");
 req(Array.isArray(c.cases)&&c.cases.length===72,"case count");
 const expected=new Map();
 for(const flag of [0n,1n])for(const a of edges)for(const b of edges){
  let fault=null,value=null;
  if(flag===0n)value="42";
  else if(b===0n)fault="division_by_zero";
  else{const abs=x=>x<0n?-x:x,q=abs(a)/abs(b),signed=(a<0n)!==(b<0n)?-q:q;if(signed<min||signed>max)fault="integer_overflow";else value=String(signed);}
  expected.set([flag,a,b].join(":"),{fault,value});
 }
 const counts={value:0,division_by_zero:0,integer_overflow:0};
 for(const row of c.cases){
  req(row!==null&&typeof row==="object"&&Object.keys(row).sort().join(",")==="a,b,expected,fault,flag","row fields");
  for(const field of ["flag","a","b"])req(typeof row[field]==="string"&&/^(0|-?[1-9][0-9]*)$/.test(row[field]),"canonical operand");
  const key=[row.flag,row.a,row.b].join(":"),want=expected.get(key);
  req(want!==undefined,"duplicate or extra operand triple");req(want.fault===row.fault&&want.value===row.expected,"wrong expected outcome "+key);
  counts[row.fault??"value"]++;expected.delete(key);
 }
 req(expected.size===0&&counts.value===65&&counts.division_by_zero===6&&counts.integer_overflow===1,"coverage");
 return counts;
}
function controls(c,verify){
 const mutations=[
  x=>{x.cases[0].expected="43"},x=>{x.cases[0].expected=42},x=>{x.cases[0].flag="00"},
  x=>{x.cases[0]={...x.cases[1]}},x=>{x.cases.pop()},
  x=>{x.cases.find(y=>y.fault==="division_by_zero").fault="integer_overflow"},
  x=>{x.cases.find(y=>y.fault==="integer_overflow").fault=null},
  x=>{x.source=x.source.replace("flag eq 0","flag eq 1")}
 ];
 for(const mutate of mutations){const copy=JSON.parse(JSON.stringify(c));mutate(copy);let rejected=false;try{verify(copy)}catch{rejected=true}if(!rejected)throw Error("mutation survived");}
 return mutations.length;
}
const bytes=readFileSync(new URL("../formal/research-lazy-division-corpus-v1.json",import.meta.url));
const pin=createHash("sha1").update("blob "+bytes.length+"\0").update(bytes).digest("hex");
if(pin!=="327ce5e87e0dfee41702c7595cf422ecccd1ba40")throw Error("corpus Git blob mismatch");
const corpus=JSON.parse(bytes);
console.log(JSON.stringify({evidence:"HOST_CORPUS_ONLY",counts:verify(corpus),negativeControls:controls(corpus,verify)}));
