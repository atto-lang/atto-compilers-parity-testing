// Executes the shared candidate corpus through actual compiler output.
// JS ESM and Rust-to-Wasm only. Never promotes host model evidence.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
const [backend,compilerPath,corpusPath,...extra]=process.argv.slice(2);
assert.equal(extra.length,0);
assert.ok(['js-esm','rust-wasm'].includes(backend));
assert.ok(compilerPath&&corpusPath);
const input=readFileSync(corpusPath,'utf8');
assert.ok(Buffer.byteLength(input)<=256*1024);
const rows=input.trimEnd().split('\n').map(line=>JSON.parse(line));
assert.equal(rows.length,162);
const sources=new Set();
for(const [i,r] of rows.entries()){
  assert.equal(Object.keys(r).sort().join(','),'expected_exit,expected_value,id,source,status');
  assert.equal(r.id,'typed-'+String(i).padStart(3,'0'));
  assert.equal(r.status,'NOT_EXECUTED');
  assert.equal(r.expected_exit,0);
  assert.ok(Number.isSafeInteger(r.expected_value));
  assert.ok(typeof r.source==='string'&&r.source.startsWith('// oreslang:checked-i64-v1\n'));
  assert.ok(Buffer.byteLength(r.source)<=2048&&!sources.has(r.source));
  sources.add(r.source);
}
const compiler=resolve(compilerPath);
const scratch=mkdtempSync(join(tmpdir(),'atto-typed-scalar-'));
let values=0,lazy=0,faults=0;
try {
  const js=backend==='js-esm'?await import(pathToFileURL(compiler).href):null;
  for(const [i,r] of rows.entries()){
    try {
      let result;
      if(js){
        const ir=js.compileToProgramIRV2(r.source),esm=js.compileProgramV2(r.source);
        assert.equal(js.compileProgramIRV2(JSON.parse(JSON.stringify(ir))),esm);
        const guest=await import('data:text/javascript;charset=utf-8,'+encodeURIComponent(esm));
        assert.equal(guest.candidate(),BigInt(r.expected_value));
        result=guest.main();
      }else{
        const src=join(scratch,r.id+'.atto'),out=join(scratch,r.id+'.wasm');
        writeFileSync(src,r.source);
        const run=spawnSync(compiler,[src,'-o',out],{cwd:scratch,encoding:'utf8',timeout:60000,maxBuffer:8*1024*1024});
        assert.ifError(run.error);assert.equal(run.signal,null);assert.equal(run.status,0,run.stderr);
        const wasm=readFileSync(out);
        assert.ok(WebAssembly.validate(wasm));
        const module=new WebAssembly.Module(wasm);
        assert.deepEqual(WebAssembly.Module.imports(module),[]);
        const guest=new WebAssembly.Instance(module,{}).exports;
        result=guest.main();
        assert.equal(guest.panic_code.value,0);
      }
      assert.equal(result,0n);
      values++;if(i>=150)lazy++;
    }catch(error){throw new Error(backend+' failed candidate '+r.id,{cause:error});}
  }
  assert.equal(values,162);assert.equal(lazy,12);
  // Select the previously unselected overflowing branch without changing
  // its operands. Compilation rejection is NOT counted as a runtime fault.
  // These 12 paired controls exercise add, subtract, and multiply, both
  // branch directions and both safe values.
  for(const [i,row] of rows.slice(150).entries()){
    const guard=i%4<2?1:0;
    const before='((0) eq ('+guard+'))';
    const after='((0) eq ('+(1-guard)+'))';
    assert.equal(row.source.split(before).length,2,'unique generated guard');
    const selected=row.source.replace(before,after);
    assert.notEqual(selected,row.source);
    const id=row.id+'-selected';
    try{
      if(js){
        const ir=js.compileToProgramIRV2(selected),esm=js.compileProgramV2(selected);
        assert.equal(js.compileProgramIRV2(JSON.parse(JSON.stringify(ir))),esm);
        const guest=await import('data:text/javascript;charset=utf-8,'+encodeURIComponent(esm));
        const isOverflow=e=>e instanceof RangeError&&e.code==='integer_overflow';
        assert.throws(()=>guest.candidate(),isOverflow);
        assert.throws(()=>guest.main(),isOverflow);
      }else{
        const src=join(scratch,id+'.atto'),out=join(scratch,id+'.wasm');
        writeFileSync(src,selected);
        const run=spawnSync(compiler,[src,'-o',out],{cwd:scratch,encoding:'utf8',timeout:60000,maxBuffer:8*1024*1024});
        assert.ifError(run.error);assert.equal(run.signal,null);assert.equal(run.status,0,run.stderr);
        const wasm=readFileSync(out);assert.ok(WebAssembly.validate(wasm));
        const module=new WebAssembly.Module(wasm);
        assert.deepEqual(WebAssembly.Module.imports(module),[]);
        const guest=new WebAssembly.Instance(module,{}).exports;
        assert.equal(guest.panic_code.value,0);
        assert.throws(()=>guest.main(),WebAssembly.RuntimeError);
        assert.notEqual(guest.panic_code.value,0);
      }
      faults++;
    }catch(error){throw new Error(backend+' failed selected fault '+id,{cause:error});}
  }
  assert.equal(faults,12);
  console.log(JSON.stringify({backend,values,lazy,faults,evidence:'EXECUTED_GUEST',typed_faults:js?'integer_overflow':'NOT_CERTIFIED_WASM_TRAP'}));
}finally{rmSync(scratch,{recursive:true,force:true});}
