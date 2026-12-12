// Execution-host qualification: same source compiler, separate actual Worker host.
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
const [compilerPath,fixtureDir,hostPath,mode='execute']=process.argv.slice(2);
assert.ok(['execute','expect-rs-memory-denial'].includes(mode));
const dir=resolve(fixtureDir);
const {runIsolatedCoreGuest}=await import(pathToFileURL(resolve(hostPath)).href);
function compile(name){
 const out=join(dir,name+'.wasm');assert.ok(!existsSync(out));
 const r=spawnSync(resolve(compilerPath),[join(dir,name+'.atto'),'-o',out],{encoding:'utf8',timeout:60000});
 assert.ifError(r.error);assert.equal(r.signal,null);return {r,out};
}
for(const [name,want] of [['positive',42n],['changed',1n]]){
 const {r,out}=compile(name);assert.equal(r.status,0,r.stderr);
 const bytes=readFileSync(out),sha256=createHash('sha256').update(bytes).digest('hex');
 assert.ok(WebAssembly.validate(bytes));
 const direct=new WebAssembly.Instance(new WebAssembly.Module(bytes),{}).exports;
 assert.equal(direct.main(),want);assert.equal(direct.panic_code.value,0);
 const options={entry:'main',expectedSha256:sha256,maxMemoryPages:2,timeoutMs:10000};
 // Digest checking is tested independently of the required memory ABI.
 await assert.rejects(runIsolatedCoreGuest(bytes,{...options,expectedSha256:'0'.repeat(64)}),/SHA-256 mismatch/);
 if(mode==='expect-rs-memory-denial'){
   await assert.rejects(runIsolatedCoreGuest(bytes,options),/guest requires exactly one privately defined, bounded linear memory/);
   console.log('WORKER_PROFILE_DENIAL_CONFIRMED '+name+' '+sha256);
 }else{
   const result=await runIsolatedCoreGuest(bytes,options);
   assert.equal(result.value,want);assert.equal(result.admission.sha256,sha256);
   assert.equal(result.admission.imports,0);assert.equal(result.admission.hostCapabilities,0);
   assert.ok(result.admission.memoryMaximumPages<=2);
   console.log('WORKER_EXECUTED '+name+' '+sha256+' '+result.value);
 }
}
const {r,out}=compile('invalid');assert.equal(r.status,1,r.stderr);
assert.ok(!existsSync(out));
console.log(mode==='execute'?'BORROW_RANGE_WORKER_HOST_PASS':'BORROW_RANGE_RS_WORKER_ABI_INCOMPATIBLE_CONFIRMED; HOST_GUEST_NOT_EXECUTED');
