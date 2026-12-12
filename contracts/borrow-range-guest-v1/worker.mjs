// Execution-host qualification: same source compiler, separate actual Worker host.
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
const [compilerPath,fixtureDir,hostPath]=process.argv.slice(2);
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
 const result=await runIsolatedCoreGuest(bytes,options);
 assert.equal(result.value,want);assert.equal(result.admission.sha256,sha256);
 assert.equal(result.admission.imports,0);assert.equal(result.admission.hostCapabilities,0);
 assert.ok(result.admission.memoryMaximumPages<=2);
 await assert.rejects(runIsolatedCoreGuest(bytes,{...options,expectedSha256:'0'.repeat(64)}),/sha.?256|digest|hash/i);
 console.log('WORKER_EXECUTED '+name+' '+sha256+' '+result.value);
}
const {r,out}=compile('invalid');assert.equal(r.status,1,r.stderr);
assert.ok(!existsSync(out));
console.log('BORROW_RANGE_WORKER_HOST_PASS');
