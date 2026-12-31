// Alternate native routes, NOT canonical ternary source admission.
// Forge: callable statement-if, Cranelift: specialized Boolean guard,
// with runtime a/b operands. Exact values and fault observations only.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
const [backend,compilerArg,corpusPath,...extra]=process.argv.slice(2);
assert.equal(extra.length,0);
assert.ok(['forge','cranelift'].includes(backend));
assert.ok(compilerArg&&corpusPath);
const compiler=resolve(compilerArg);
const bytes=readFileSync(corpusPath);
assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),'327ce5e87e0dfee41702c7595cf422ecccd1ba40');
const corpus=JSON.parse(bytes);
assert.equal(corpus.cases.length,72);
const dir=mkdtempSync(join(tmpdir(),'atto-adapted-division-'));
const src=join(dir,'guest.atto'),artifact=join(dir,backend==='forge'?'guest.s':'guest.o'),driver=join(dir,'driver.c'),exe=join(dir,'guest');
const lit=n=>n==='-9223372036854775808'?'(-9223372036854775807 - 1)':'('+n+')';
const cLit=n=>n==='-9223372036854775808'?'INT64_MIN':'('+n+'LL)';
function invoke(cmd,args){
 const r=spawnSync(cmd,args,{cwd:dir,timeout:60000,maxBuffer:8*1024*1024});
 assert.ifError(r.error);assert.equal(r.signal,null);return r;
}
function run(cmd,args,id){
 const r=invoke(cmd,args);assert.equal(r.status,0,id+': '+r.stderr.toString());return r.stdout;
}
const counts={value:0,division_by_zero:0,integer_overflow:0};
try{
 for(const [i,c] of corpus.cases.entries()){
  const id=backend+' case '+i;
  assert.ok(c.flag==='0'||c.flag==='1');
  const fault=c.fault;
  const source=backend==='forge'
   ? '// oreslang:checked-i64-v1\nfnc choose(int flag, int a, int b): int { if flag eq 0 then return 42; fi return a / b; }\npub fnc main(): int { return choose('+[c.flag,c.a,c.b].map(lit).join(',')+'); }\n'
   : '// oreslang:checked-i64-v1\npub fnc main(int a, int b): int { return '+(c.flag==='0'?'true':'false')+' ? 42 : a / b; }\n';
  writeFileSync(src,source);
  const emitted=run(compiler,backend==='forge'?['emit-call-asm','x86_64',src]:['emit-object',src],id+' compile');
  assert.ok(emitted.length,id+' empty artifact');
  writeFileSync(artifact,emitted);
  const check=backend==='forge'
   ? 'struct outcome { int64_t value; uint64_t tag,effect; }; extern void oresforge_entry_effect(struct outcome*); int main(void){struct outcome o={-1,1,1};oresforge_entry_effect(&o);return o.tag || '+(fault?'o.effect!='+(fault==='division_by_zero'?65538:65537)+'ULL':'o.effect || o.value!='+cLit(c.expected))+';}'
   : 'extern int32_t oreslang_scalar_entry(int64_t,int64_t,int64_t,int64_t,int64_t*); int main(void){int64_t v=1234567;int32_t rc=oreslang_scalar_entry('+cLit(c.a)+','+cLit(c.b)+',0,0,&v);return rc!='+(fault==='division_by_zero'?2:fault==='integer_overflow'?1:0)+' || v!='+(fault?'1234567':cLit(c.expected))+';}';
  writeFileSync(driver,'#include <stdint.h>\n'+check+'\n');
  for(const opt of ['-O0','-O2']){
   run('cc',['-std=c11','-Wall','-Wextra','-Werror','-fsanitize=undefined','-fno-sanitize-recover=all',opt,driver,artifact,'-o',exe],id+' link '+opt);
   const result=invoke(exe,[]);
   assert.equal(result.status,0,id+' '+opt+' '+JSON.stringify(c));
   assert.equal(result.stdout.length,0);assert.equal(result.stderr.length,0);
   counts[fault??'value']++;
  }
 }
 assert.deepEqual(counts,{value:130,division_by_zero:12,integer_overflow:2});
 console.log(JSON.stringify({backend,counts,scope:backend==='forge'?'CALLABLE_STATEMENT_IF_ADAPTED':'BOOLEAN_GUARD_SPECIALIZED_ADAPTED',canonical_ternary:'NOT_QUALIFIED'}));
}finally{rmSync(dir,{recursive:true,force:true});}
