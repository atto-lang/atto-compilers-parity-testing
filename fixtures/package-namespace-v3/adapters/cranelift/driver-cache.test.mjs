// Synthetic C-emitting driver, not actual Cranelift or guest qualification.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,rmSync,writeFileSync,symlinkSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {CraneliftV3Adapter,checkedElf,checkedExecutable} from './native-session.mjs';
const sha=s=>createHash('sha256').update(s).digest('hex');
const header='schema_version = "2"\n[project]\nroot = "."\n';
const pm=header+'[packages.checkout]\nfiles = ["src/unit0.ores"]\n';
const source='namespace billing;\npub fnc function0(): int { return 0; }\n';
const cm=header+'[packages.client]\nfiles = ["src/main.ores"]\n[namespace_dependencies.checkout]\nmanifest = "../checkout/.ores.pkg.toml"\npackage = "checkout"\nmanifest_sha256 = "'+sha(pm)+'"\nsources_sha256 = "'+sha('src/unit0.ores\n'+sha(source)+'\n')+'"\n';
const args={consumer:'namespace client;\nimport namespace billing as provider from "checkout";\npub fnc main(): void {\n  stdio.println(provider.function0());\n  return;\n}\n',consumerManifest:cm,providerManifest:pm,sources:new Map([['src/unit0.ores',source]])};
const driver=n=>[
 '#!/bin/sh','set -eu','cat >/dev/null','f=$(mktemp)',"trap 'rm -f \"$f\"' EXIT",
 'printf "%s\\n" \'#include <stdint.h>\' \'int32_t oreslang_scalar_entry(int64_t a,int64_t b,int64_t c,int64_t d,int64_t*out){*out='+n+';return 0;}\' | cc -x c -c - -o "$f"',
 'cat "$f"',''
].join('\n');
test('persistent driver replacement invalidates warm artifacts and failed replacement is atomic',()=>{
 const root=mkdtempSync(join(tmpdir(),'atto-driver-adapter-'));
 const old=process.env.ATTO_CRANELIFT_DRIVER;
 try{
  const p=join(root,'driver'),guest=join(root,'guest');
  const execute=a=>{
   writeFileSync(guest,Buffer.from(a.code,'base64'),{mode:0o700});
   const out=spawnSync(guest,[],{encoding:'utf8',timeout:5000});
   assert.equal(out.status,0,String(out.error??out.stderr));return out.stdout;
  };
  process.env.ATTO_CRANELIFT_DRIVER=p;
  writeFileSync(p,driver(7),{mode:0o700});
  const session=new CraneliftV3Adapter(),first=session.build(args),warm=session.build(args);
  assert.equal(execute(first),'7\n');assert.equal(warm.relinked,0);assert.equal(warm.artifactReused,1);
  writeFileSync(p,driver(9));
  const next=session.build(args);
  assert.notEqual(next.driverSha256,first.driverSha256);assert.equal(next.compiled,1);assert.equal(next.relinked,1);assert.equal(execute(next),'9\n');
  writeFileSync(p,'#!/bin/sh\nexit 7\n');assert.throws(()=>session.build(args),/native compiler\/link:/);
  writeFileSync(p,driver(9));
  const recovered=session.build(args);
  assert.equal(recovered.relinked,0);assert.equal(recovered.code,next.code);assert.equal(execute(recovered),'9\n');
 }finally{
  if(old===undefined)delete process.env.ATTO_CRANELIFT_DRIVER;else process.env.ATTO_CRANELIFT_DRIVER=old;
  rmSync(root,{recursive:true,force:true});
 }
});

test('replacement of a PATH-selected linker utility cannot reuse a warm artifact',()=>{
 const root=mkdtempSync(join(tmpdir(),'atto-link-tool-cache-'));
 const oldDriver=process.env.ATTO_CRANELIFT_DRIVER,oldPath=process.env.PATH;
 try{
  const p=join(root,'driver'),tool=join(root,'objcopy');
  const real=spawnSync('which',['objcopy'],{encoding:'utf8'}).stdout.trim();
  assert.ok(real.startsWith('/'));
  writeFileSync(p,driver(7),{mode:0o700});
  writeFileSync(tool,'#!/bin/sh\nexec "'+real+'" "$@"\n',{mode:0o700});
  process.env.ATTO_CRANELIFT_DRIVER=p;process.env.PATH=root+':'+oldPath;
  const session=new CraneliftV3Adapter(),first=session.build(args);
  assert.equal(session.build(args).relinked,0);
  writeFileSync(tool,'#!/bin/sh\nexit 19\n');
  assert.throws(()=>session.build(args),/native compiler\/link:/);
  writeFileSync(tool,'#!/bin/sh\nexec "'+real+'" "$@"\n');
  const recovered=session.build(args);
  assert.equal(recovered.relinked,0);assert.equal(recovered.code,first.code);
  writeFileSync(tool,'#!/bin/sh\n# new tool revision\nexec "'+real+'" "$@"\n');
  const changed=session.build(args);
  assert.notEqual(changed.domain,first.domain);assert.equal(changed.compiled,1);assert.equal(changed.relinked,1);
  assert.equal(changed.code,first.code);
 }finally{
  if(oldDriver===undefined)delete process.env.ATTO_CRANELIFT_DRIVER;else process.env.ATTO_CRANELIFT_DRIVER=oldDriver;
  if(oldPath===undefined)delete process.env.PATH;else process.env.PATH=oldPath;
  rmSync(root,{recursive:true,force:true});
 }
});

test('persistent toolchain change during compilation cannot publish staged artifacts',()=>{
 const root=mkdtempSync(join(tmpdir(),'atto-link-tool-change-'));
 const oldDriver=process.env.ATTO_CRANELIFT_DRIVER,oldPath=process.env.PATH;
 try{
  const p=join(root,'driver'),tool=join(root,'objcopy');
  const real=spawnSync('which',['objcopy'],{encoding:'utf8'}).stdout.trim();
  assert.ok(real.startsWith('/'));
  const wrapper='#!/bin/sh\nexec "'+real+'" "$@"\n';
  writeFileSync(tool,wrapper,{mode:0o700});
  writeFileSync(p,driver(7),{mode:0o700});
  process.env.ATTO_CRANELIFT_DRIVER=p;process.env.PATH=root+':'+oldPath;
  const session=new CraneliftV3Adapter(),first=session.build(args);
  const escaped=tool.replaceAll("'","'\\''");
  writeFileSync(p,driver(9).replace('set -eu','set -eu\nprintf "\\n# modified during build\\n" >> \''+escaped+'\''));
  assert.throws(()=>session.build(args),/E_TOOLCHAIN_IDENTITY: toolchain changed during build/);
  writeFileSync(p,driver(7));writeFileSync(tool,wrapper);
  const recovered=session.build(args);
  assert.equal(recovered.relinked,0);assert.equal(recovered.code,first.code);
 }finally{
  if(oldDriver===undefined)delete process.env.ATTO_CRANELIFT_DRIVER;else process.env.ATTO_CRANELIFT_DRIVER=oldDriver;
  if(oldPath===undefined)delete process.env.PATH;else process.env.PATH=oldPath;
  rmSync(root,{recursive:true,force:true});
 }
});

// Independent finite reference: identities are abstract binary values, not hashes;
// publication is atomic and the trusted toolchain does not undergo hostile ABA.
test('bounded cache identity and publication model detects every omitted component',()=>{
 const fields=['driver','cc','objcopy','readelf','searchPath'];
 const eq=(a,b,omit=-1)=>((a^b)&(31^(omit<0?0:1<<omit)))===0;
 function decision(old,start,end,compiled,complete,omitWarm=-1,omitPublish=-1){
  const warm=eq(old,start,omitWarm);
  if(!eq(start,end,omitPublish)||!complete||(!warm&&!compiled))return 'reject';
  return warm?'reuse':'publish';
 }
 const mutants=Object.fromEntries(fields.flatMap(f=>[['warm:'+f,0],['publish:'+f,0]]));
 let cases=0,reuse=0,publish=0,reject=0;
 for(let old=0;old<32;old++)for(let start=0;start<32;start++)for(let end=0;end<32;end++)
 for(const compiled of [false,true])for(const complete of [false,true]){
  // Numeric exact equality is an independent oracle for this bit-vector domain.
  const expected=start!==end||!complete?'reject':old===start?'reuse':compiled?'publish':'reject';
  assert.equal(decision(old,start,end,compiled,complete),expected);
  if(expected==='reuse')reuse++;else if(expected==='publish')publish++;else reject++;
  for(let i=0;i<fields.length;i++){
   if(decision(old,start,end,compiled,complete,i)!==expected)mutants['warm:'+fields[i]]++;
   if(decision(old,start,end,compiled,complete,-1,i)!==expected)mutants['publish:'+fields[i]]++;
  }
  cases++;
 }
 assert.equal(cases,131072);assert.ok(Object.values(mutants).every(v=>v>0));
 console.log('TOOLCHAIN_CACHE_MODEL',JSON.stringify({cases,reuse,publish,reject,mutants}));
});

// Test with synthetic values only; never read or print actual credentials.
function output(root,artifact){
 const guest=join(root,'guest');writeFileSync(guest,Buffer.from(artifact.code,'base64'),{mode:0o700});
 const p=spawnSync(guest,[],{encoding:'utf8',timeout:5000});
 assert.equal(p.status,0,String(p.error??p.stderr));return p.stdout;
}
test('ambient environment is not inherited by compiler subprocesses',()=>{
 const root=mkdtempSync(join(tmpdir(),'atto-env-cache-'));
 const old=process.env.ATTO_CRANELIFT_DRIVER,previous=process.env.ATTO_SYNTHETIC_VALUE;
 try{
  const p=join(root,'driver');
  // The same driver bytes produce a different object if ambient values leak.
  writeFileSync(p,driver(7).replace('*out=7;', '*out=\'"${ATTO_SYNTHETIC_VALUE:-7}"\';'),{mode:0o700});
  process.env.ATTO_CRANELIFT_DRIVER=p;process.env.ATTO_SYNTHETIC_VALUE='9';
  const session=new CraneliftV3Adapter(),cold=session.build(args);
  assert.equal(output(root,cold),'7\n');
  process.env.ATTO_SYNTHETIC_VALUE='11';
  const warm=session.build(args),clean=new CraneliftV3Adapter().build(args);
  assert.equal(warm.relinked,0);assert.equal(output(root,clean),'7\n');assert.equal(warm.code,clean.code);
 }finally{
  if(old===undefined)delete process.env.ATTO_CRANELIFT_DRIVER;else process.env.ATTO_CRANELIFT_DRIVER=old;
  if(previous===undefined)delete process.env.ATTO_SYNTHETIC_VALUE;else process.env.ATTO_SYNTHETIC_VALUE=previous;
  rmSync(root,{recursive:true,force:true});
 }
});
test('executable invocation aliases are distinct even when resolved bytes match',()=>{
 const root=mkdtempSync(join(tmpdir(),'atto-alias-cache-'));
 const old=process.env.ATTO_CRANELIFT_DRIVER;
 try{
  const p=join(root,'driver'),alias=join(root,'other-driver');
  writeFileSync(p,driver(7).replace('set -eu','set -eu\ncase "$0" in */other-driver) val=9;; *) val=7;; esac').replace('*out=7;', '*out=\'"$val"\';'),{mode:0o700});
  symlinkSync(p,alias);process.env.ATTO_CRANELIFT_DRIVER=p;
  const session=new CraneliftV3Adapter(),first=session.build(args);
  assert.equal(output(root,first),'7\n');
  process.env.ATTO_CRANELIFT_DRIVER=alias;const second=session.build(args);
  assert.equal(second.driverSha256,first.driverSha256);assert.notEqual(second.domain,first.domain);
  assert.equal(second.relinked,1);assert.equal(output(root,second),'9\n');
  assert.equal(second.code,new CraneliftV3Adapter().build(args).code);
 }finally{
  if(old===undefined)delete process.env.ATTO_CRANELIFT_DRIVER;else process.env.ATTO_CRANELIFT_DRIVER=old;
  rmSync(root,{recursive:true,force:true});
 }
});
test('working directory changes invalidate the fixture cache',()=>{
 const root=mkdtempSync(join(tmpdir(),'atto-cwd-cache-'));
 const old=process.env.ATTO_CRANELIFT_DRIVER,cwd=process.cwd();
 try{
  const p=join(root,'driver'),a=join(root,'a'),b=join(root,'b');mkdirSync(a);mkdirSync(b);
  writeFileSync(p,driver(7).replace('set -eu','set -eu\ncase "$PWD" in */b) val=9;; *) val=7;; esac').replace('*out=7;', '*out=\'"$val"\';'),{mode:0o700});
  process.env.ATTO_CRANELIFT_DRIVER=p;process.chdir(a);
  const session=new CraneliftV3Adapter(),first=session.build(args);assert.equal(output(root,first),'7\n');
  process.chdir(b);const second=session.build(args);assert.equal(second.relinked,1);assert.equal(output(root,second),'9\n');
  assert.equal(second.code,new CraneliftV3Adapter().build(args).code);
 }finally{
  process.chdir(cwd);if(old===undefined)delete process.env.ATTO_CRANELIFT_DRIVER;else process.env.ATTO_CRANELIFT_DRIVER=old;
  rmSync(root,{recursive:true,force:true});
 }
});

// Equality-only quotient: XOR against the start identity represents all
// relative differences, without counting equivalent absolute assignments.
// Environment here denotes the fixed child policy, not arbitrary ambient data.
test('expanded cache identity quotient detects all admission and publication omissions',()=>{
 const fields=['driver','cc','objcopy','readelf','searchPath','invocationPaths','cwd','childEnvironment'];
 const all=(1<<fields.length)-1;
 const mutants=Object.fromEntries(fields.flatMap(f=>[['warm:'+f,0],['publish:'+f,0]]));
 const decision=(priorDiff,endDiff,compiled,complete,warmMask=all,publishMask=all)=>{
  const warm=(priorDiff&warmMask)===0;
  if((endDiff&publishMask)!==0||!complete||(!warm&&!compiled))return 'reject';
  return warm?'reuse':'publish';
 };
 let cases=0,reuse=0,publish=0,reject=0;
 for(let prior=0;prior<=all;prior++)for(let end=0;end<=all;end++)
 for(const compiled of [false,true])for(const complete of [false,true]){
  const expected=end!==0||!complete?'reject':prior===0?'reuse':compiled?'publish':'reject';
  assert.equal(decision(prior,end,compiled,complete),expected);
  if(expected==='reuse')reuse++;else if(expected==='publish')publish++;else reject++;
  for(let i=0;i<fields.length;i++){
   if(decision(prior,end,compiled,complete,all^(1<<i))!==expected)mutants['warm:'+fields[i]]++;
   if(decision(prior,end,compiled,complete,all,all^(1<<i))!==expected)mutants['publish:'+fields[i]]++;
  }
  cases++;
 }
 assert.equal(cases,262144);assert.ok(Object.values(mutants).every(v=>v>0));
 console.log('EXPANDED_CACHE_MODEL',JSON.stringify({cases,reuse,publish,reject,mutants}));
});

test('individual and aggregate ELF budgets fail before publication; previous cache remains intact',()=>{
 const root=mkdtempSync(join(tmpdir(),'atto-object-budget-'));
 const old=process.env.ATTO_CRANELIFT_DRIVER;
 try{
  const p=join(root,'driver');
  // Synthetic valid ELF with source-dependent read-only padding. No Atto compiler.
  const script=['#!/bin/sh','set -eu','src=$(cat)','f=$(mktemp)',"trap 'rm -f \"$f\"' EXIT",
   'case "$src" in *"return 99"*) n=920000;; *"return 98"*) n=1200000;; *) n=1;; esac',
   'printf "%s\\n" "#include <stdint.h>" "__attribute__((used)) static const unsigned char payload[$n]={1};" "int32_t oreslang_scalar_entry(int64_t a,int64_t b,int64_t c,int64_t d,int64_t*out){*out=7;return 0;}" | cc -x c -c - -o "$f"',
   'cat "$f"',''].join('\n');
  writeFileSync(p,script,{mode:0o700});process.env.ATTO_CRANELIFT_DRIVER=p;
  const many=(count,value)=>{
   const sources=new Map(Array.from({length:count},(_,i)=>['src/u'+i+'.ores','namespace billing;\npub fnc f'+i+'(): int { return '+value+'; }\n']).sort(([a],[b])=>a<b?-1:a>b?1:0));
   const pm2=header+'[packages.checkout]\nfiles = ['+[...sources.keys()].map(k=>'"'+k+'"').join(', ')+']\n';
   const inv=[...sources].map(([k,v])=>k+'\n'+sha(v)+'\n').join('');
   return {sources,providerManifest:pm2,consumerManifest:cm.replace(sha(pm),sha(pm2)).replace(sha('src/unit0.ores\n'+sha(source)+'\n'),sha(inv)),consumer:args.consumer.replace('provider.function0()','provider.f0()')};
  };
  const s=new CraneliftV3Adapter(),valid=many(10,0),first=s.build(valid);
  assert.throws(()=>s.build(many(10,98)),/E_ARTIFACT_BUDGET/);
  assert.throws(()=>s.build(many(10,99)),/E_ARTIFACT_BUDGET/);
  const recovered=s.build(valid);assert.equal(recovered.code,first.code);assert.equal(recovered.relinked,0);assert.equal(recovered.artifactReused,10);
  assert.ok(recovered.objectBytes>0&&recovered.objectBytes<8*1024*1024);
 }finally{if(old===undefined)delete process.env.ATTO_CRANELIFT_DRIVER;else process.env.ATTO_CRANELIFT_DRIVER=old;rmSync(root,{recursive:true,force:true});}
});

test('aggregate budget counts both reused provider objects and new argument helpers',()=>{
 const root=mkdtempSync(join(tmpdir(),'atto-arg-budget-'));
 const old=process.env.ATTO_CRANELIFT_DRIVER;
 try{
  const p=join(root,'driver');
  const script=['#!/bin/sh','set -eu','src=$(cat)','f=$(mktemp)',"trap 'rm -f \"$f\"' EXIT",
   'case "$src" in *"return 99"*) n=920000;; *) n=1;; esac',
   'printf "%s\\n" "#include <stdint.h>" "__attribute__((used)) static const unsigned char payload[$n]={1};" "int32_t oreslang_scalar_entry(int64_t a,int64_t b,int64_t c,int64_t d,int64_t*out){*out=7;return 0;}" | cc -x c -c - -o "$f"','cat "$f"',''].join('\n');
  writeFileSync(p,script,{mode:0o700});process.env.ATTO_CRANELIFT_DRIVER=p;
  const provider='namespace billing;\npub fnc function0(int a, int b, int c): int { return 99; }\n';
  const make=v=>({...args,sources:new Map([['src/unit0.ores',provider]]),consumerManifest:cm.replace(sha('src/unit0.ores\n'+sha(source)+'\n'),sha('src/unit0.ores\n'+sha(provider)+'\n')),consumer:args.consumer.replace('  stdio.println(provider.function0());',Array(3).fill('  stdio.println(provider.function0('+v+','+v+','+v+'));').join('\n'))});
  const s=new CraneliftV3Adapter(),first=s.build(make(0));
  assert.throws(()=>s.build(make(99)),/E_ARTIFACT_BUDGET: aggregate/);
  const recovered=s.build(make(0));assert.equal(recovered.code,first.code);assert.equal(recovered.relinked,0);assert.equal(recovered.artifactReused,1);assert.equal(recovered.argumentReused,9);
 }finally{if(old===undefined)delete process.env.ATTO_CRANELIFT_DRIVER;else process.env.ATTO_CRANELIFT_DRIVER=old;rmSync(root,{recursive:true,force:true});}
});

// Bounded abstract accounting oracle. Unit sizes represent decoded bytes;
// 4-unit total and 3-unit single-object bounds are intentionally small.
test('bounded aggregate accounting and atomic rejection model',()=>{
 const sizes=[0,1,2,3,4]; const count=4;const mutants={skipReused:0,skipArguments:0,skipIndividual:0,skipAggregate:0,publishPartial:0};let cases=0,accepted=0,rejected=0;
 function decide(entries,fail,mutant){let bytes=0,staged=0;for(let i=0;i<entries.length;i++){const [size,reused,arg]=entries[i];if(fail===i||size>3&&mutant!=='skipIndividual')return mutant==='publishPartial'?staged:-1;const charge=(reused&&mutant==='skipReused'||arg&&mutant==='skipArguments')?0:size;if(bytes+charge>4&&mutant!=='skipAggregate')return mutant==='publishPartial'?staged:-1;bytes+=charge;staged++;}return staged;}
 for(let word=0;word<20**count;word++){
  let x=word;const entries=[];for(let i=0;i<count;i++){const d=x%20;x=Math.floor(x/20);entries.push([sizes[d%5],Math.floor(d/5)%2===1, d>=10]);}
  // Test all four fault positions on a reduced three-object subdomain, and
  // complete four-object candidates over every combination of sizes/roles.
  const faults=word<20**3?[0,1,2,3,-1]:[-1];
  for(const fault of faults){const expected=fault===-1&&entries.every(e=>e[0]<=3)&&entries.reduce((sum,e)=>sum+e[0],0)<=4?count:-1;assert.equal(decide(entries,fault),expected);cases++;if(expected===count)accepted++;else rejected++;for(const m of Object.keys(mutants))if(decide(entries,fault,m)!==expected)mutants[m]++;}
 }
 assert.ok(Object.values(mutants).every(n=>n>0));console.log('ARTIFACT_BUDGET_MODEL',JSON.stringify({cases,accepted,rejected,mutants}));
});

test('oversize final executable is rejected without replacing the valid cache',()=>{
 const root=mkdtempSync(join(tmpdir(),'atto-link-budget-'));
 const oldDriver=process.env.ATTO_CRANELIFT_DRIVER,oldPath=process.env.PATH;
 try{
  const p=join(root,'driver'),cc=join(root,'cc');
  const real=spawnSync('which',['cc'],{encoding:'utf8'}).stdout.trim();assert.ok(real.startsWith('/'));
  const wrapper='#!/bin/sh\nexec "'+real+'" "$@"\n';
  writeFileSync(p,driver(7),{mode:0o700});writeFileSync(cc,wrapper,{mode:0o700});process.env.ATTO_CRANELIFT_DRIVER=p;process.env.PATH=root+':'+oldPath;
  const s=new CraneliftV3Adapter(),first=s.build(args);
  // Only inflate the final linked output; leave provider and host objects valid.
  writeFileSync(cc,['#!/bin/sh','set -eu','"'+real+'" "$@"','case "$1" in -Wl,*) for last do :; done; truncate -s 9000000 "$last";; esac',''].join('\n'));
  assert.throws(()=>s.build(args),/E_ARTIFACT_BUDGET/);
  writeFileSync(cc,wrapper);const recovered=s.build(args);assert.equal(recovered.code,first.code);assert.equal(recovered.relinked,0);
 }finally{if(oldDriver===undefined)delete process.env.ATTO_CRANELIFT_DRIVER;else process.env.ATTO_CRANELIFT_DRIVER=oldDriver;if(oldPath===undefined)delete process.env.PATH;else process.env.PATH=oldPath;rmSync(root,{recursive:true,force:true});}
});

test('unreferenced malformed object cannot enter the cache',()=>{
 const root=mkdtempSync(join(tmpdir(),'atto-bad-obj-'));
 const oldDriver=process.env.ATTO_CRANELIFT_DRIVER,oldPath=process.env.PATH;
 try{
  const p=join(root,'driver'),tool=join(root,'objcopy');
  const real=spawnSync('which',['objcopy'],{encoding:'utf8'}).stdout.trim();
  const wrapper='#!/bin/sh\nexec "'+real+'" "$@"\n';
  writeFileSync(p,driver(7),{mode:0o700});writeFileSync(tool,wrapper,{mode:0o700});
  process.env.ATTO_CRANELIFT_DRIVER=p;process.env.PATH=root+':'+oldPath;
  const sources=new Map([['src/unit0.ores',source],['src/unit1.ores',source.replace('function0','function1')]]);
  const pm2=pm.replace('"src/unit0.ores"','"src/unit0.ores", "src/unit1.ores"');
  const inv=[...sources].map(([k,v])=>k+'\n'+sha(v)+'\n').join('');
  const input={...args,sources,providerManifest:pm2,consumerManifest:cm.replace(sha(pm),sha(pm2)).replace(sha('src/unit0.ores\n'+sha(source)+'\n'),sha(inv))};
  const session=new CraneliftV3Adapter(),first=session.build(input);
  // Alter only the unused provider's object machine identifier, leaving ELF magic intact.
  writeFileSync(tool,['#!/bin/sh','set -eu','"'+real+'" "$@"','case "$2" in *provider_function1) printf "\\000\\000" | dd of="$4" bs=1 seek=18 conv=notrunc status=none;; esac',''].join('\n'));
  // objcopy arguments: --redefine-sym, mapping, input, output.
  assert.throws(()=>session.build(input),/E_ARTIFACT_FORMAT/);
  writeFileSync(tool,wrapper);const recovered=session.build(input);assert.equal(recovered.relinked,0);assert.equal(recovered.code,first.code);
 }finally{if(oldDriver===undefined)delete process.env.ATTO_CRANELIFT_DRIVER;else process.env.ATTO_CRANELIFT_DRIVER=oldDriver;if(oldPath===undefined)delete process.env.PATH;else process.env.PATH=oldPath;rmSync(root,{recursive:true,force:true});}
});

test('cached executable bytes must independently deny executable stack despite inspector output',()=>{
 const root=mkdtempSync(join(tmpdir(),'atto-stack-bytes-'));
 const oldDriver=process.env.ATTO_CRANELIFT_DRIVER,oldPath=process.env.PATH;
 try{
  const p=join(root,'driver'),cc=join(root,'cc'),inspector=join(root,'readelf');
  const realCC=spawnSync('which',['cc'],{encoding:'utf8'}).stdout.trim(),realRead=spawnSync('which',['readelf'],{encoding:'utf8'}).stdout.trim();
  const ccWrapper='#!/bin/sh\nexec "'+realCC+'" "$@"\n',readWrapper='#!/bin/sh\nexec "'+realRead+'" "$@"\n';
  writeFileSync(p,driver(7),{mode:0o700});writeFileSync(cc,ccWrapper,{mode:0o700});writeFileSync(inspector,readWrapper,{mode:0o700});
  process.env.ATTO_CRANELIFT_DRIVER=p;process.env.PATH=root+':'+oldPath;
  const s=new CraneliftV3Adapter(),first=s.build(args);
  writeFileSync(cc,['#!/bin/sh','case "$1" in -Wl,*) exec "'+realCC+'" "$@" -Wl,-z,execstack;; *) exec "'+realCC+'" "$@";; esac',''].join('\n'));
  writeFileSync(inspector,'#!/bin/sh\nprintf "GNU_STACK RW\\n"\n');
  // Do not execute the intentionally malformed-policy fixture.
  assert.throws(()=>s.build(args),/E_NAMESPACE_STACK/);
  writeFileSync(cc,ccWrapper);writeFileSync(inspector,readWrapper);const recovered=s.build(args);assert.equal(recovered.relinked,0);assert.equal(recovered.code,first.code);
 }finally{if(oldDriver===undefined)delete process.env.ATTO_CRANELIFT_DRIVER;else process.env.ATTO_CRANELIFT_DRIVER=oldDriver;if(oldPath===undefined)delete process.env.PATH;else process.env.PATH=oldPath;rmSync(root,{recursive:true,force:true});}
});

// Bounded concrete parser differential. Fabricated headers are never executed;
// acceptance means only this narrow header/stack predicate, not loadability.
test('concrete ELF admission matches independent bounded layout oracle',()=>{
 const machine={x64:62,arm64:183}[process.arch];assert.ok(machine);
 let cases=0,accepted=0,rejected=0;
 for(const kind of ['object','executable'])for(const type of [0,1,2,3])
 for(const native of [false,true])for(const data of [1,2])for(const klass of [1,2])
 for(const version of [0,1])for(const ehsize of [63,64])
 for(const phnum of [0,1,2])for(const phoff of [0,63,64,144,2**32])
 for(const phsize of [55,56])for(const stack of ['none','rw','rwx','duplicate']){
  const b=Buffer.alloc(256);b.set([0x7f,0x45,0x4c,0x46,klass,data,1]);
  b.writeUInt16LE(type,16);b.writeUInt16LE(native?machine:0,18);b.writeUInt32LE(version,20);
  b.writeBigUInt64LE(BigInt(phoff),32);b.writeBigUInt64LE(192n,40);
  b.writeUInt16LE(ehsize,52);b.writeUInt16LE(phsize,54);b.writeUInt16LE(phnum,56);
  b.writeUInt16LE(64,58);b.writeUInt16LE(1,60);
  // Avoid corrupting header or out-of-range offsets in the fixture itself.
  const geom=phnum===0?phoff===0:phsize===56&&phoff>=64&&phoff+56*phnum<=b.length;
  if(geom&&phnum>0&&stack!=='none'){
   b.writeUInt32LE(0x6474e551,phoff);b.writeUInt32LE(stack==='rwx'?7:6,phoff+4);
   if(stack==='duplicate'&&phnum===2){b.writeUInt32LE(0x6474e551,phoff+56);b.writeUInt32LE(6,phoff+60);}
  }
  const wanted=native&&data===1&&klass===2&&version===1&&ehsize===64&&geom&&
   (kind==='object'?type===1&&phnum===0:(type===2||type===3)&&phnum>0&&(stack==='rw'||stack==='duplicate'&&phnum===1));
  let got;try{checkedElf(b,b.length,kind);got=true;}catch(e){assert.match(String(e),/E_ARTIFACT_FORMAT|E_NAMESPACE_STACK/);got=false;}
  assert.equal(got,wanted,JSON.stringify({kind,type,native,data,klass,version,ehsize,phnum,phoff,phsize,stack}));
  cases++;if(got)accepted++;else rejected++;
 }
 console.log('ELF_HEADER_DIFFERENTIAL',JSON.stringify({cases,accepted,rejected}));
 assert.ok(accepted>0&&rejected>accepted);
 // Targeted integer/table geometry controls: no overflow, no extended table profile.
 const b=Buffer.alloc(128);b.set([0x7f,0x45,0x4c,0x46,2,1,1]);b.writeUInt16LE(1,16);b.writeUInt16LE(machine,18);b.writeUInt32LE(1,20);b.writeUInt16LE(64,52);b.writeBigUInt64LE(64n,40);b.writeUInt16LE(64,58);b.writeUInt16LE(1,60);
 assert.equal(checkedElf(b,128,'object'),b);
 for(const offset of [0n,63n,65n,2n**64n-1n]){const c=Buffer.from(b);c.writeBigUInt64LE(offset,40);assert.throws(()=>checkedElf(c,128,'object'),/E_ARTIFACT_FORMAT/);}
 assert.throws(()=>checkedElf(b.subarray(0,63),128,'object'),/E_ARTIFACT_FORMAT/);
 assert.throws(()=>checkedElf(b,127,'object'),/E_ARTIFACT_BUDGET/);
});

test('reject invalid load segments in linked executable and preserve prior cache',()=>{
 const root=mkdtempSync(join(tmpdir(),'atto-load-segments-'));
 const oldDriver=process.env.ATTO_CRANELIFT_DRIVER,oldPath=process.env.PATH;
 try{
  const p=join(root,'driver'),cc=join(root,'cc'),edit=join(root,'edit.py');
  const real=spawnSync('which',['cc'],{encoding:'utf8'}).stdout.trim();
  const wrapper='#!/bin/sh\nexec "'+real+'" "$@"\n';
  writeFileSync(p,driver(7),{mode:0o700});writeFileSync(cc,wrapper,{mode:0o700});
  process.env.ATTO_CRANELIFT_DRIVER=p;process.env.PATH=root+':'+oldPath;
  const s=new CraneliftV3Adapter(),first=s.build(args);
  writeFileSync(edit,`import sys,struct\np=sys.argv[1]; mode=sys.argv[2]\nb=bytearray(open(p,'rb').read()); phoff=struct.unpack_from('<Q',b,32)[0]; n=struct.unpack_from('<H',b,56)[0]\nfor i in range(n):\n a=phoff+56*i\n if struct.unpack_from('<I',b,a)[0]!=1: continue\n if mode=='wx': struct.pack_into('<I',b,a+4,7)\n elif mode=='extent': struct.pack_into('<Q',b,a+8,len(b)+1)\n elif mode=='memsz': struct.pack_into('<Q',b,a+40,0)\n elif mode=='entry': struct.pack_into('<Q',b,24,2**64-1)\n break\nopen(p,'wb').write(b)\n`);
  for(const mode of ['wx','extent','memsz','entry']){
   writeFileSync(cc,['#!/bin/sh','set -eu','"'+real+'" "$@"','case "$1" in -Wl,*) for last do :; done; python3 "'+edit+'" "$last" '+mode+';; esac',''].join('\n'));
   assert.throws(()=>s.build(args),/E_ARTIFACT_LOAD/,mode);
  }
  writeFileSync(cc,wrapper);const recovered=s.build(args);assert.equal(recovered.relinked,0);assert.equal(recovered.code,first.code);
 }finally{if(oldDriver===undefined)delete process.env.ATTO_CRANELIFT_DRIVER;else process.env.ATTO_CRANELIFT_DRIVER=oldDriver;if(oldPath===undefined)delete process.env.PATH;else process.env.PATH=oldPath;rmSync(root,{recursive:true,force:true});}
});

// Exercise the concrete admitted-byte predicate, independently calculated with
// small exact Number arithmetic. Synthetic layouts are never executed.
test('load segment validation matches independent bounded layout oracle',()=>{
 const machine={x64:62,arm64:183}[process.arch];assert.ok(machine);
 let cases=0,accepted=0,rejected=0;
 for(const flags of [0,1,2,3,4,5,6,7])for(const offset of [0,1,128,255,256,257])
 for(const vaddr of [0,1,128,255])for(const filesz of [0,1,2,128,256])
 for(const memsz of [0,1,2,128,256])for(const align of [0,1,2,3,4,256])
 for(const entry of [0,1,2,128,255,256]){
  const b=Buffer.alloc(256);b.set([0x7f,0x45,0x4c,0x46,2,1,1]);
  b.writeUInt16LE(3,16);b.writeUInt16LE(machine,18);b.writeUInt32LE(1,20);
  b.writeBigUInt64LE(BigInt(entry),24);b.writeBigUInt64LE(64n,32);b.writeUInt16LE(64,52);b.writeUInt16LE(56,54);b.writeUInt16LE(2,56);
  b.writeUInt32LE(1,64);b.writeUInt32LE(flags,68);
  for(const [at,val] of [[72,offset],[80,vaddr],[96,filesz],[104,memsz],[112,align]])b.writeBigUInt64LE(BigInt(val),at);
  b.writeUInt32LE(0x6474e551,120);b.writeUInt32LE(6,124);
  const expected=[1,5].includes(flags)&&offset+filesz<=256&&filesz<=memsz&&[0,1,2,4,256].includes(align)&&
    (align<=1||(vaddr-offset)%align===0)&&entry>=vaddr&&entry<vaddr+filesz;
  let got;try{checkedExecutable(b,b.length);got=true;}catch(e){assert.match(String(e),/E_ARTIFACT_LOAD/);got=false;}
  assert.equal(got,expected,JSON.stringify({flags,offset,vaddr,filesz,memsz,align,entry}));
  cases++;if(got)accepted++;else rejected++;
 }
 // Isolate 64-bit overflow using otherwise valid aligned, file-backed entry.
 const b=Buffer.alloc(256);b.set([0x7f,0x45,0x4c,0x46,2,1,1]);b.writeUInt16LE(3,16);b.writeUInt16LE(machine,18);b.writeUInt32LE(1,20);b.writeBigUInt64LE(64n,32);b.writeUInt16LE(64,52);b.writeUInt16LE(56,54);b.writeUInt16LE(2,56);b.writeUInt32LE(1,64);b.writeUInt32LE(5,68);b.writeBigUInt64LE(1n,96);b.writeBigUInt64LE(1n,104);b.writeUInt32LE(0x6474e551,120);b.writeUInt32LE(6,124);
 assert.equal(checkedExecutable(b,256),b);
 b.writeBigUInt64LE(2n**64n-1n,24);b.writeBigUInt64LE(2n**64n-1n,80);assert.throws(()=>checkedExecutable(b,256),/E_ARTIFACT_LOAD/);
 assert.equal(cases,172800);assert.ok(accepted>0&&rejected>accepted);
 console.log('ELF_LOAD_DIFFERENTIAL',JSON.stringify({cases,accepted,rejected}));
});

// Page-level W^X checks must consider disjoint byte intervals sharing a page.
// These synthetic ELF layouts are never executed.
function twoLoadLayout(first,second){
 const b=Buffer.alloc(512),machine={x64:62,arm64:183}[process.arch];
 b.set([0x7f,0x45,0x4c,0x46,2,1,1]);b.writeUInt16LE(3,16);b.writeUInt16LE(machine,18);b.writeUInt32LE(1,20);
 const entry=(first.flags&1)?first.start:second.start;
 b.writeBigUInt64LE(BigInt(entry),24);b.writeBigUInt64LE(64n,32);b.writeUInt16LE(64,52);b.writeUInt16LE(56,54);b.writeUInt16LE(3,56);
 for(const [i,s] of [first,second].entries()){
  const at=64+i*56;b.writeUInt32LE(1,at);b.writeUInt32LE(s.flags,at+4);
  b.writeBigUInt64LE(BigInt(s.start),at+16);b.writeBigUInt64LE(BigInt(Math.min(s.size,1)),at+32);b.writeBigUInt64LE(BigInt(s.size),at+40);
 }
 b.writeUInt32LE(0x6474e551,176);b.writeUInt32LE(6,180);return b;
}
test('separate writable and executable segments must not share a permission page',()=>{
 const page=process.arch==='arm64'?65536:4096;
 const x={start:0,size:1,flags:5};
 for(const w of [{start:0,size:1,flags:6},{start:1,size:1,flags:6},{start:page-1,size:1,flags:6}]){
  for(const b of [twoLoadLayout(x,w),twoLoadLayout(w,x)])assert.throws(()=>checkedExecutable(b,b.length),/E_ARTIFACT_PAGE_WX/);
 }
 for(const w of [{start:page,size:1,flags:6},{start:0,size:0,flags:6},{start:0,size:1,flags:4}]){
  const b=twoLoadLayout(x,w);assert.equal(checkedExecutable(b,b.length),b);
 }
});
test('concrete two-segment permission admission matches independent page enumeration',()=>{
 const page=process.arch==='arm64'?65536:4096;
 const starts=[0,1,page-1,page,page+1,2*page-1,2*page];
 const sizes=[0,1,2,page-1,page,page+1,2*page];
 const modes=[0,1,2,4,5,6];
 let cases=0,accepted=0,rejected=0,wxRejected=0;
 // Enumerate each segment's occupied pages independently of the sweep.
 const pages=s=>{const p=[];for(let x=0;x<4;x++)if(s.size>0&&s.start<(x+1)*page&&x*page<s.start+s.size)p.push(x);return p;};
 for(const a of starts)for(const b of starts)for(const n of sizes)for(const m of sizes)for(const f of modes)for(const g of modes){
  const first={start:a,size:n,flags:f},second={start:b,size:m,flags:g};
  const entryValid=(f&1)?n>0||((g&1)&&m>0&&a===b):((g&1)!==0&&m>0);
  const overlap=pages(first).some(p=>pages(second).includes(p));
  const wx=overlap&&(((f&1)&&(g&2))||((f&2)&&(g&1)));
  const expected=!!entryValid&&!wx;
  const bytes=twoLoadLayout(first,second);let actual;
  try{checkedExecutable(bytes,bytes.length);actual=true;}catch(e){assert.match(String(e),/E_ARTIFACT_LOAD|E_ARTIFACT_PAGE_WX/);actual=false;}
  assert.equal(actual,expected,JSON.stringify({first,second}));cases++;if(actual)accepted++;else rejected++;if(entryValid&&wx)wxRejected++;
 }
 assert.equal(cases,86436);assert.ok(wxRejected>0&&accepted>0);
 console.log('ELF_PAGE_WX_DIFFERENTIAL',JSON.stringify({cases,accepted,rejected,wxRejected}));
});
