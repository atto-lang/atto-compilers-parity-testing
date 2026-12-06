// Exact identical-source differential of three compiled artifact paths.
// Requires sibling public checkouts named rust, js and parity, with caller-
// verified commit/tree identity. No fallback interpreters or host-only passes.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const [rustExe,rustDir,jsDir]=process.argv.slice(2);
assert(rustExe&&rustDir&&jsDir,'usage: node differential.mjs RUST_EXE RUST_DIR JS_DIR');
const js=await import(pathToFileURL(resolve(jsDir,'src/callable-metadata-closed-scalar-v1.mjs')).href);
const schema='@bind(int scale ?= 2,int bias ?= 1) fnc configured(int x) -> int { return scale*x+bias; }';
const src=(call,bindings='')=>schema+' fnc main() -> int { '+bindings+' return '+call+'; }';
const fixtures=[];
const add=(id,source,want)=>fixtures.push({id,source,want});
add('default',src('configured(20)'),'41');
add('explicit',src('configured::bind(bias=2,scale=4)(10)'),'42');
add('short',src('configured::(scale=4,bias=2)(10)'),'42');
add('alias',src('configured(10)+a(10)','const a = configured::(scale=4,bias=2);'),'63');
add('reuse',src('a(10)+a(20)+a(30)','const a = configured::();'),'123');
add('zero','@bind(int bias) fnc f() -> int { return bias; } fnc main() -> int { return f::(bias=42)(); }','42');
add('two','@bind(int scale ?= 2,int bias) fnc f(int x,int y) -> int { return scale*x-y+bias; } fnc main() -> int { return f::(bias=5)(19,1); }','42');
const maxParams=Array.from({length:16},(_,i)=>'int p'+i).join(',');
const maxArgs=Array.from({length:16},(_,i)=>i).join(',');
const weights=Array.from({length:16},(_,i)=>'p'+i+'*'+(i+1)).join('+');
add('max-arity','@bind(int offset ?= 2) fnc f('+maxParams+') -> int { return '+weights+'+offset; } fnc main() -> int { return f::()('+maxArgs+'); }','1362');
const fields=Array.from({length:16},(_,i)=>'int m'+i+' ?= '+(i-8)).join(',');
const terms=Array.from({length:16},(_,i)=>'m'+i+'*'+(i+1)).join('+');
add('max-schema','@bind('+fields+') fnc f(int x) -> int { return x+('+terms+'); } fnc main() -> int { return f::(m15=-99,m0=88)(42); }','-1286');
add('min',src('configured::(scale=1,bias=0)(-9223372036854775808)'),'-9223372036854775808');
add('max',src('configured::(scale=1,bias=0)(9223372036854775807)'),'9223372036854775807');
add('overflow',src('configured::(scale=2,bias=0)(9223372036854775807)'),'trap');
add('arg-overflow','@bind(int bias ?= 0) fnc f(int x,int y) -> int { return bias; } fnc main() -> int { return f::()(1,9223372036854775807+1); }','trap');
add('min-neg',src('configured::(scale=-1,bias=0)(-9223372036854775808)'),'trap');
for(const [i,call] of ['configured::(scale=1,scale=2)(10)','configured::(x=1)(10)','configured::(scale=true)(10)','configured::()(10,20)','configured::()()','configured::()(configured(10))','configured::(bias=9223372036854775808)(1)','1 |> configured()'].entries())add('deny-'+i,src(call),'reject');
add('required','@bind(int bias) fnc f() -> int { return bias; } fnc main() -> int { return f(); }','reject');
add('collision','@bind(int x ?= 1) fnc f(int x) -> int { return x; } fnc main() -> int { return f(1); }','reject');
add('unused-alias',src('configured(1)','const unused = configured::();'),'reject');
for(let i=0;i<24;i++){
  const scale=BigInt(i%7-3),bias=BigInt(i%11-5),x=BigInt(i*13-70);
  const labels=i%2?'bias='+bias+',scale='+scale:'scale='+scale+',bias='+bias;
  add('generated-'+i,src('configured::('+labels+')('+x+')'),String(scale*x+bias));
}
assert.equal(new Set(fixtures.map(f=>f.id)).size,fixtures.length);
function run(file,args,input){
  const r=spawnSync(file,args,{input,timeout:15000,maxBuffer:1024*1024});
  if(r.error||r.signal||r.status===null)throw Error('tool failure '+String(r.error??r.signal));
  return r;
}
function rustCompile(mode,s){
  const r=run(rustExe,[mode],s);
  if(r.status===2){assert.equal(r.stdout.length,0);assert(r.stderr.length>0);return null;}
  assert.equal(r.status,0,r.stderr.toString());assert(r.stdout.length>0);return r.stdout;
}
function rustGuest(mode,bytes){
  const gate=resolve(rustDir,'tests',mode==='wasm'?'callable_metadata_wasm_shape_v1.cjs':'callable_metadata_esm_gate_v1.cjs');
  const r=run(process.execPath,[gate],bytes);
  assert.equal(r.status,0,r.stderr.toString());const out=r.stdout.toString();return out==='trap:1'?'trap':out;
}
async function independentGuest(artifact){
  const mod=await import('data:text/javascript;base64,'+Buffer.from(artifact).toString('base64'));
  assert.deepEqual(Object.keys(mod),['main']);
  try{const n=mod.main();assert.equal(typeof n,'bigint');return String(n);}
  catch(e){if(e?.code==='integer_overflow')return 'trap';throw e;}
}
let guestExecutions=0,rejections=0;
for(const {id,source,want} of fixtures){
  const w=rustCompile('wasm',source),r=rustCompile('esm',source);
  let j;try{j=js.compileClosedMetadataScalar(source);}catch(e){if(!(e instanceof Error)||e.name!=='ProgramCompileError')throw e;j=null;}
  if(want==='reject'){
    assert.equal(w,null,id+' Rust/Wasm');assert.equal(r,null,id+' Rust/ESM');assert.equal(j,null,id+' JS');rejections+=3;
  }else{
    assert(w&&r&&j,id+' missing artifact');
    assert.equal(rustGuest('wasm',w),want,id+' Rust/Wasm');
    assert.equal(rustGuest('esm',r),want,id+' Rust/ESM');
    assert.equal(await independentGuest(j),want,id+' independent JS');guestExecutions+=3;
  }
}
console.log(JSON.stringify({cases:fixtures.length,guestExecutions,rejections,targets:3}));
