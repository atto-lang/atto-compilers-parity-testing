import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [compilerPath,fixturePath,hostPath]=process.argv.slice(2);
const compiler=resolve(compilerPath), fixtures=resolve(fixturePath), host=resolve(hostPath);
const load=path=>import(pathToFileURL(resolve(host,path)).href);
const {compileOresToWasm}=await load('scripts/compile-ores.mjs');
const {runIsolatedCoreGuest}=await load('src/isolated-runner.mjs');
const {readAtomicRelease}=await load('scripts/atomic-release.mjs');
const sha=b=>createHash('sha256').update(b).digest('hex');
const digest=sha(readFileSync(compiler));
const build=(name)=>compileOresToWasm({compiler,compilerSha256:digest,source:resolve(fixtures+'/'+name+'.atto'),output:resolve(fixtures+'/'+name+'.wasm'),environment:'browser',publication:'atomic'});
for(const [name,want] of [['positive',42n],['changed',1n]]){
 const receipt=await build(name);const release=await readAtomicRelease(resolve(fixtures+'/'+name+'.wasm'));
 assert.equal(receipt.sourceSha256,sha(readFileSync(fixtures+'/'+name+'.atto')));
 assert.equal(receipt.wasmSha256,sha(release.wasm));
 const options={expectedSha256:receipt.wasmSha256,timeoutMs:10000};
 const r=await runIsolatedCoreGuest(release.wasm,options);
 assert.equal(r.value,want);assert.equal(r.admission.imports,0);assert.equal(r.admission.hostCapabilities,0);assert.equal(r.admission.memoryMaximumPages,2);
 await assert.rejects(runIsolatedCoreGuest(release.wasm,{...options,expectedSha256:'0'.repeat(64)}),/SHA-256 mismatch/);
 console.log('LLVM_WORKER_EXECUTED',name,r.value,receipt.wasmSha256);
}
await assert.rejects(build('invalid'),e=>e.status===1&&e.signal===null&&e.stdout===''&&/^oreslang-llvmc: argument 'start_bytes' requires int, got bool at byte [0-9]+ \[file: source\.atto\]\n?$/.test(e.stderr));
for(const suffix of ['', '.artifact.json','.provenance.json','.current.json','.releases'])assert.ok(!existsSync(fixtures+'/invalid.wasm'+suffix));
console.log('BORROW_RANGE_LLVM_WORKER_PASS');
