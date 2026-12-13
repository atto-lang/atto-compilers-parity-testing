// Guest runtime adapter; orchestration and fixture generation are in Rust.
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
const [kind,compilerPath,fixtureDir]=process.argv.slice(2);
const dir=resolve(fixtureDir);
if(kind==='js'){
 const {compileProgramV2}=await import(pathToFileURL(resolve(compilerPath)).href);
 async function guest(name){const source=readFileSync(join(dir,name+'.atto'),'utf8');const js=compileProgramV2(source);return (await import('data:text/javascript;charset=utf-8,'+encodeURIComponent(js))).main();}
 assert.equal(await guest('positive'),42n);assert.equal(await guest('changed'),1n);
 assert.throws(()=>compileProgramV2(readFileSync(join(dir,'invalid.atto'),'utf8')));
}else if(kind==='rs'){
 function compile(name){const out=join(dir,name+'.wasm');assert.ok(!existsSync(out));const r=spawnSync(resolve(compilerPath),[join(dir,name+'.atto'),'-o',out],{encoding:'utf8',timeout:60000});assert.ifError(r.error);assert.equal(r.signal,null);return {r,out};}
 for(const [name,want] of [['positive',42n],['changed',1n]]){const {r,out}=compile(name);assert.equal(r.status,0,r.stderr);const bytes=readFileSync(out);assert.ok(WebAssembly.validate(bytes));const m=new WebAssembly.Module(bytes);assert.deepEqual(WebAssembly.Module.imports(m),[]);const {exports:e}=new WebAssembly.Instance(m,{});assert.equal(e.main(),want);assert.equal(e.panic_code.value,0);}
 const {r,out}=compile('invalid');assert.equal(r.status,1,r.stderr);assert.ok(!existsSync(out));
}else throw new Error('unknown adapter');
console.log('BORROW_RANGE_GUEST_PASS '+kind+' 32 positive assertions, changed expectation, type rejection');
