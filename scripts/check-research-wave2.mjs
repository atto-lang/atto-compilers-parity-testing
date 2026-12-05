// Local-only research verification. No cloning, networking, credentials or CI attestation.
// Usage: node scripts/check-research-wave2.mjs /path/to/authorized/checkouts
// Optional: --self-test checks the parity model blob at local HEAD (shallow checkout supported).
import {readFileSync,realpathSync} from "node:fs";
import {resolve,dirname,join,sep} from "node:path";
import {fileURLToPath} from "node:url";
import {spawnSync} from "node:child_process";
import {createHash} from "node:crypto";
const root=resolve(dirname(fileURLToPath(import.meta.url)),"..");
const manifest=JSON.parse(readFileSync(join(root,"formal/research-wave2-evidence-plan.json"),"utf8"));
function requireThat(ok,message){if(!ok)throw Error(message);}
const hex=s=>typeof s==="string"&&/^[a-f0-9]{40}$/.test(s);
const safePath=s=>typeof s==="string"&&s.length<240&&s.split("/").every(p=>/^[a-zA-Z0-9_.-]+$/.test(p)&&p!=="."&&p!=="..");
function run(cmd,args,cwd,input){
 const r=spawnSync(cmd,args,{cwd,input,encoding:null,timeout:60000,maxBuffer:1024*1024,windowsHide:true});
 requireThat(!r.error&&r.status===0&&!r.signal,cmd+" failed: "+String(r.error??r.stderr).slice(0,500));
 return r.stdout;
}
function blob(bytes){return createHash("sha1").update("blob "+bytes.length+"\0").update(bytes).digest("hex");}
function validate(m){
 requireThat(m.schema==="atto.research-evidence-plan.v1"&&Array.isArray(m.entries)&&m.entries.length===15,"invalid inventory");
 const repos=new Set();
 for(const e of m.entries){
  requireThat(/^atto-lang\/[a-zA-Z0-9_.-]+$/.test(e.repository)&&!repos.has(e.repository),"invalid or duplicate repo");repos.add(e.repository);
  requireThat(hex(e.artifact_commit)&&hex(e.host_model.git_blob_sha1)&&safePath(e.host_model.path)&&e.host_model.path.endsWith(".mjs"),"invalid host pin");
  requireThat(e.guest_status==="NOT_VERIFIED"&&e.exact_head_ci==="NOT_VERIFIED","unexpected evidence promotion");
  if(e.abstract_smt)requireThat(hex(e.abstract_smt.git_blob_sha1)&&safePath(e.abstract_smt.path)&&e.abstract_smt.path.endsWith(".smt2")&&JSON.stringify(e.abstract_smt.expected)==='["unsat","sat"]',"invalid SMT plan");
 }
}
validate(manifest);
const args=process.argv.slice(2);
requireThat(args.length===1,"supply one authorized local checkout directory or --self-test");
const self=args[0]==="--self-test";
const parent=self?null:realpathSync(args[0]);
const entries=self?manifest.entries.filter(e=>e.repository==="atto-lang/atto-compilers-parity-testing"):manifest.entries;
requireThat(entries.length===(self?1:15),"wrong entry count");
let failures=0;
for(const e of entries){
 try{
  const checkout=self?root:realpathSync(join(parent,e.repository.split("/")[1]));
  requireThat(self||checkout.startsWith(parent+sep),"checkout outside authorized root");
  const read=p=>run("git",["--no-replace-objects","show",(self?"HEAD":e.artifact_commit)+":"+p],checkout);
  const bytes=read(e.host_model.path);
  requireThat(blob(bytes)===e.host_model.git_blob_sha1,"host blob mismatch");
  const out=run(process.execPath,["--input-type=module"],checkout,bytes).toString("utf8").trim();
  requireThat(out==="host model assertions passed","unexpected model result");
  console.log(e.repository+" HOST_ONLY_PASS "+(self?"HEAD matching pinned blob":e.artifact_commit));
  if(e.abstract_smt){
   const proof=read(e.abstract_smt.path);
   requireThat(blob(proof)===e.abstract_smt.git_blob_sha1,"SMT blob mismatch");
   const status=run("z3",["-in"],checkout,proof).toString("utf8").trim().split(/\s+/);
   requireThat(JSON.stringify(status)===JSON.stringify(e.abstract_smt.expected),"wrong SMT result");
   console.log(e.repository+" ABSTRACT_SMT_PASS (not backend refinement)");
  }
 }catch(err){failures++;console.error(e.repository+" NOT_VERIFIED: "+err.message);}
}
console.log("host/proof inventory only; guest execution and exact-head CI remain NOT_VERIFIED");
if(failures)process.exitCode=1;
