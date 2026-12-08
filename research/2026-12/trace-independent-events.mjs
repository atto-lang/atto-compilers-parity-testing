// Research prototype; NOT normative or guest evidence.
// Controlled concurrency testing and partial-order reduction; Coyote, https://www.microsoft.com/en-us/research/project/coyote/publications/
// Complement Java #2425/#2404 scheduler replay and legacy compiler-parity-website#5: offline comparison of a deliberately restricted trace alphabet, not a scheduler or production receipt verifier.
// Run: node research/2026-12/trace-independent-events.mjs
function test(){
 const assert=(v,m)=>{if(!v)throw Error(m)};
 const valid=e=>e&&["A","B"].includes(e.actor)&&["local_read","local_write"].includes(e.op)&&Number.isSafeInteger(e.value)&&!Object.is(e.value,-0);
 const normal=t=>{if(!t.every(valid))throw Error("nonlocal or unsupported event");return ["A","B"].map(actor=>t.filter(e=>e.actor===actor).map(e=>[e.op,e.value]))};
 const eq=(a,b)=>JSON.stringify(normal(a))===JSON.stringify(normal(b));
 const a={actor:"A",op:"local_write",value:1},b={actor:"B",op:"local_read",value:2},c={actor:"A",op:"local_write",value:3};
 const alphabet=[a,b,c],words=[[]];for(let d=0;d<5;d++)for(const w of words.filter(w=>w.length===d))for(const e of alphabet)words.push([...w,e]);
 let cases=0;for(const w of words)for(let i=0;i+1<w.length;i++){const v=[...w];[v[i],v[i+1]]=[v[i+1],v[i]];if(w[i].actor!==w[i+1].actor){assert(eq(w,v),"independent swap");cases++}}
 // Independent oracle: enumerate the connected components under adjacent
 // swaps of disjoint actor-local events; compare every pair of length <=4.
 const codes=words.filter(w=>w.length<=4).map(w=>w.map(e=>alphabet.indexOf(e)).join(""));
 const groups=new Map();let component=0;
 for(const start of codes){
  if(groups.has(start))continue;
  const queue=[start];groups.set(start,component);
  for(let j=0;j<queue.length;j++){
   const s=queue[j];
   for(let i=0;i+1<s.length;i++){
    if(alphabet[Number(s[i])].actor===alphabet[Number(s[i+1])].actor)continue;
    const t=s.slice(0,i)+s[i+1]+s[i]+s.slice(i+2);
    if(!groups.has(t)){groups.set(t,component);queue.push(t)}
   }
  }
  component++;
 }
 let pairs=0;const word=s=>[...s].map(x=>alphabet[Number(x)]);
 for(const x of codes)for(const y of codes){
  assert(eq(word(x),word(y))===(groups.get(x)===groups.get(y)),"trace equivalence component disagreement");
  pairs++;
 }
 assert(pairs===14641,"pair census");
 for(const value of [NaN,Infinity,Number.MAX_SAFE_INTEGER+1,-0]){
  let rejected=false;try{normal([{actor:"A",op:"local_read",value}])}catch{rejected=true}
  assert(rejected,"noncanonical local numeric event");
 }
 console.log(JSON.stringify({trace_pair_comparisons:pairs,components:component,scope:"finite local-only model"}));
 assert(!eq([a,c],[c,a]),"same actor order");assert(!eq([a,b],[a]),"missing event");
 let rejected=false;try{normal([{actor:"A",op:"send",value:1}])}catch{rejected=true}assert(rejected,"message events must not commute by default");return {cases,scope:"local-only events, disjoint actors; no delivery or external effects"};
}
console.log(JSON.stringify(test()));
