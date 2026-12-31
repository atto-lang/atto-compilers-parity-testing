// Replay abstract proof inventory from authorized local checkouts only.
// Layout: ROOT/atto-lang/<repo>, ROOT/volucro/<repo>. No network or export.
import {readFileSync,realpathSync} from "node:fs";
import {resolve,join,sep} from "node:path";
import {spawnSync} from "node:child_process";
import {createHash} from "node:crypto";
function validate(m){
 const req=(ok,msg)=>{if(!ok)throw Error(msg)};
 const hex=x=>typeof x==="string"&&/^[0-9a-f]{40}$/.test(x);
 const safe=x=>typeof x==="string"&&x.length<240&&x.split("/").every(p=>/^[a-zA-Z0-9_.-]+$/.test(p)&&p!=="."&&p!=="..");
 req(m.schema==="atto.research-smt-replay.v1"&&Array.isArray(m.entries)&&m.entries.length===10,"inventory");
 const seen=new Set();
 let totals=[0,0,0];
 for(const e of m.entries){
  req(/^(atto-lang|volucro)\/[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(e.repository)&&hex(e.commit)&&hex(e.blob)&&safe(e.path)&&e.path.endsWith(".smt2"),"pin");
  const k=[e.repository,e.commit,e.path].join(":");
  req(!seen.has(k),"duplicate proof");seen.add(k);
  const counts=[e.invariant_checks,e.mutation_witnesses,e.feasibility_checks];
  req(counts.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=32)&&counts[0]>0&&counts[1]>0,"query count");
  req(JSON.stringify(e.expected)===JSON.stringify([...Array(counts[0]).fill("unsat"),...Array(counts[1]+counts[2]).fill("sat")]),"query order");
  req(e.backend_refinement==="NOT_VERIFIED","unsupported refinement claim");
  totals=totals.map((v,i)=>v+counts[i]);
 }
 req(String(totals)==="48,16,5","query census");
 return totals;
}
function controls(m){
 const mutations=[
  x=>{x.entries.pop()},
  x=>{x.entries[1]=x.entries[0]},
  x=>{x.entries[0].repository="atto-lang/../x"},
  x=>{x.entries[0].path="../model.smt2"},
  x=>{x.entries[0].blob="abc"},
  x=>{x.entries[0].expected.reverse()},
  x=>{x.entries[0].mutation_witnesses=0},
  x=>{x.entries[0].backend_refinement="VERIFIED"}
 ];
 for(const mutate of mutations){const x=JSON.parse(JSON.stringify(m));mutate(x);let failed=false;try{validate(x)}catch{failed=true}if(!failed)throw Error("invalid inventory accepted");}
 return mutations.length;
}
const manifest=JSON.parse(readFileSync(new URL("../formal/research-smt-replay-v1.json",import.meta.url),"utf8"));
const totals=validate(manifest),negativeControls=controls(manifest);
const [arg,...rest]=process.argv.slice(2);
if(!arg||rest.length)throw Error("usage: replay-research-smt.mjs ROOT | --self-test");
if(arg==="--self-test"){
 console.log(JSON.stringify({evidence:"INVENTORY_ONLY",totals,negativeControls}));
}else{
 const root=realpathSync(resolve(arg));
 const run=(cmd,args,cwd,input)=>{
  const r=spawnSync(cmd,args,{cwd,input,timeout:60000,maxBuffer:1024*1024});
  if(r.error||r.signal||r.status!==0)throw Error(cmd+" failed: "+String(r.error??r.stderr).slice(0,500));
  return r.stdout;
 };
 let count=0;
 for(const e of manifest.entries){
  const repo=realpathSync(join(root,e.repository));
  if(!repo.startsWith(root+sep))throw Error("checkout escapes root");
  const bytes=run("git",["--no-replace-objects","show",e.commit+":"+e.path],repo);
  const hash=createHash("sha1").update("blob "+bytes.length+"\0").update(bytes).digest("hex");
  if(hash!==e.blob)throw Error("SMT blob mismatch: "+e.path);
  const result=run("z3",["-in"],repo,bytes).toString("utf8").trim().split(/\s+/);
  if(JSON.stringify(result)!==JSON.stringify(e.expected))throw Error("solver mismatch: "+e.path);
  count+=result.length;
  console.log(e.repository+" "+e.path+" ABSTRACT_PASS "+result.length);
 }
 if(count!==69)throw Error("replay count");
 console.log(JSON.stringify({evidence:"ABSTRACT_SOLVER_ONLY",models:10,queries:count,backend_refinement:"NOT_VERIFIED"}));
}
