// External V3 conformance adapter, not native package grammar/linker.
// Authenticating host compiles original provider source through Cranelift driver,
// renames only the verified ABI symbol, and links actual independent objects.
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync,openSync,fstatSync,readSync,closeSync,constants} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {toolchainIdentity,sameToolchain} from './driver-identity.mjs';
function run(toolchain,command,args,input){
 const p=spawnSync(command,args,{input,encoding:null,maxBuffer:8*1024*1024,timeout:30000,env:toolchain.env,cwd:toolchain.cwd});
 if(p.error||p.status!==0)throw Error('native compiler/link: '+String(p.error??p.stderr));
 return p.stdout;
}
function scratch(fn){
 const d=mkdtempSync(join(tmpdir(),'cranelift-v3-'));
 try{return fn(d)}finally{rmSync(d,{recursive:true,force:true})}
}
// Provisional host-fixture budgets; not a process memory ceiling. Both the
// last valid cache and staged replacement can coexist during a transaction.
const MAX_OBJECT_BYTES=1024*1024,MAX_OBJECT_CACHE_BYTES=8*1024*1024,MAX_LINKED_BYTES=8*1024*1024;
// Deliberately narrow Linux host fixture: ELF64 little-endian on x64/arm64.
// Validate the exact admitted bytes; this is not a general ELF verifier.
export function checkedElf(bytes,max,kind){
 if(bytes.length>max)throw Error('E_ARTIFACT_BUDGET: individual ELF exceeds limit');
 const bad=()=>{throw Error('E_ARTIFACT_FORMAT: invalid native ELF header or table')};
 const machine={x64:62,arm64:183}[process.arch];
 if(!machine||bytes.length<64||!bytes.subarray(0,7).equals(Buffer.from([0x7f,0x45,0x4c,0x46,2,1,1])))bad();
 const type=bytes.readUInt16LE(16);
 if(bytes.readUInt16LE(18)!==machine||bytes.readUInt32LE(20)!==1||bytes.readUInt16LE(52)!==64)bad();
 const table=(off,entry,count,expected)=>{
  if(count===0)return off===0n;
  return entry===expected&&off>=64n&&off+BigInt(entry)*BigInt(count)<=BigInt(bytes.length);
 };
 const phoff=bytes.readBigUInt64LE(32),phsize=bytes.readUInt16LE(54),phnum=bytes.readUInt16LE(56);
 const shoff=bytes.readBigUInt64LE(40),shsize=bytes.readUInt16LE(58),shnum=bytes.readUInt16LE(60);
 if(!table(phoff,phsize,phnum,56)||!table(shoff,shsize,shnum,64)||phnum===0xffff)bad();
 if(kind==='object'){
  if(type!==1||phnum!==0||shnum===0)bad();
 }else if(kind==='executable'){
  if((type!==2&&type!==3)||phnum===0)bad();
  let stacks=0;
  for(let i=0;i<phnum;i++){
   const at=Number(phoff)+i*phsize;
   if(bytes.readUInt32LE(at)===0x6474e551){
    stacks++;
    if(bytes.readUInt32LE(at+4)!==6)throw Error('E_NAMESPACE_STACK: non-executable RW stack required in admitted bytes');
   }
  }
  if(stacks!==1)throw Error('E_NAMESPACE_STACK: exactly one GNU_STACK required in admitted bytes');
 }else bad();
 return bytes;
}
// Validate a narrow executable load profile, not a complete kernel loader.
// Conservatively prohibit writable/executable overlap at page granularity.
export function checkedExecutable(bytes,max){
 checkedElf(bytes,max,'executable');
 const bad=()=>{throw Error('E_ARTIFACT_LOAD: invalid load segment or entry point')};
 const end=BigInt(bytes.length),maxAddress=(1n<<64n)-1n;
 const phoff=Number(bytes.readBigUInt64LE(32)),phnum=bytes.readUInt16LE(56);
 const entry=bytes.readBigUInt64LE(24);
 // x64 Linux base pages are 4 KiB. For arm64, use the conservative
 // maximum supported base page (64 KiB), which may reject smaller-page layouts.
 const page=process.arch==='arm64'?65536n:4096n, intervals=[];
 let entryBacked=false;
 for(let i=0;i<phnum;i++){
  const at=phoff+i*56;
  if(bytes.readUInt32LE(at)!==1)continue;
  const flags=bytes.readUInt32LE(at+4),offset=bytes.readBigUInt64LE(at+8);
  const vaddr=bytes.readBigUInt64LE(at+16),filesz=bytes.readBigUInt64LE(at+32);
  const memsz=bytes.readBigUInt64LE(at+40),align=bytes.readBigUInt64LE(at+48);
  if((flags&3)===3||offset>end||filesz>end-offset||filesz>memsz||memsz>maxAddress-vaddr)bad();
  if(align>1n&&((align&(align-1n))!==0n||offset%align!==vaddr%align))bad();
  if((flags&1)!==0&&entry>=vaddr&&entry-vaddr<filesz)entryBacked=true;
  // Half-open page interval; use BigInt so rounding cannot wrap at 2^64.
  if(memsz!==0n&&(flags&3)!==0)intervals.push({lo:vaddr/page,hi:(vaddr+memsz+page-1n)/page,flags});
 }
 if(!entryBacked)bad();
 // Sweep sorted starts, keeping the furthest exclusive end for each permission.
 // O(n log n) in header count, independent of mapped address range.
 intervals.sort((a,b)=>a.lo<b.lo?-1:a.lo>b.lo?1:0);
 let writeEnd=0n,execEnd=0n;
 for(const {lo,hi,flags} of intervals){
  if(((flags&1)!==0&&lo<writeEnd)||((flags&2)!==0&&lo<execEnd))
   throw Error('E_ARTIFACT_PAGE_WX: writable and executable load pages overlap');
  if((flags&1)!==0&&hi>execEnd)execEnd=hi;
  if((flags&2)!==0&&hi>writeEnd)writeEnd=hi;
 }
 return bytes;
}
function readBoundedElf(path,max,kind){
 const fd=openSync(path,constants.O_RDONLY|constants.O_NONBLOCK|constants.O_NOFOLLOW);
 try{
  const before=fstatSync(fd,{bigint:true});
  if(!before.isFile()||before.size>BigInt(max))throw Error('E_ARTIFACT_BUDGET: output must be a bounded regular file');
  const data=Buffer.alloc(Number(before.size));let offset=0;
  while(offset<data.length){const n=readSync(fd,data,offset,data.length-offset,null);if(n===0)throw Error('E_ARTIFACT_FORMAT: truncated output');offset+=n;}
  const extra=Buffer.alloc(1),trailing=readSync(fd,extra,0,1,null),after=fstatSync(fd,{bigint:true});
  if(trailing!==0||before.size!==after.size||before.mtimeNs!==after.mtimeNs||before.ctimeNs!==after.ctimeNs)throw Error('E_ARTIFACT_FORMAT: output changed while reading');
  return kind==='executable'?checkedExecutable(data,max):checkedElf(data,max,kind);
 }finally{closeSync(fd)}
}
// Count decoded bytes, including reused objects and argument helpers. Never
// serialize full artifact bodies into the link key; hash each object once.
function artifact(bytes){return {code:bytes.toString('base64'),bytes:bytes.length,digest:createHash('sha256').update(bytes).digest('hex')};}
function compile(toolchain,source,ns,symbol,arity,prefix='provider_'){
 return scratch(d=>{
  const object=run(toolchain,toolchain.driver.invocation,['emit-namespace-provider-object',ns,symbol,String(arity)],source);
  const raw=join(d,'raw.o'),out=join(d,'provider.o');
  writeFileSync(raw,checkedElf(object,MAX_OBJECT_BYTES,'object'));
  run(toolchain,toolchain.tools.objcopy.invocation,['--redefine-sym','oreslang_scalar_entry='+prefix+symbol,raw,out]);
  return artifact(readBoundedElf(out,MAX_OBJECT_BYTES,'object'));
 });
}
function link(toolchain,calls,exports,argumentsByName){
 return scratch(d=>{
  const unique=[...new Set(calls.map(c=>c.symbol))],objects=[];
  for(const symbol of unique){
   const p=join(d,'provider_'+symbol+'.o');writeFileSync(p,Buffer.from(exports.get(symbol).code,'base64'));objects.push(p);
  }
  for(const [symbol,entry] of argumentsByName){
   const p=join(d,'argument_'+symbol+'.o');writeFileSync(p,Buffer.from(entry.code,'base64'));objects.push(p);
  }
  const signature='(int64_t,int64_t,int64_t,int64_t,int64_t*);';
  const statements=calls.map((c,i)=>{
   const names=c.args.map((a,j)=>'v_'+i+'_'+j);
   const args=c.args.map((a,j)=>'int64_t '+names[j]+'; if(argument_'+a+'(0,0,0,0,&'+names[j]+')!=0)return 2;').join('\n');
   const padded=[...names,...Array(4-names.length).fill('0')].join(',');
   return args+'\nif(provider_'+c.symbol+'('+padded+',&out)!=0)return 3; printf("%" PRId64 "\\n",out);';
  });
  const host='#include <stdint.h>\n#include <inttypes.h>\n#include <stdio.h>\n'+
    unique.map(s=>'extern int32_t provider_'+s+signature).join('\n')+'\n'+
    [...argumentsByName.keys()].map(s=>'extern int32_t argument_'+s+signature).join('\n')+
    '\nint main(void){int64_t out=0;\n'+statements.join('\n')+'\nreturn 0;\n}\n';
  const obj=join(d,'host.o'),exe=join(d,'guest');
  run(toolchain,toolchain.tools.cc.invocation,['-x','c','-c','-','-o',obj],host);
  readBoundedElf(obj,MAX_OBJECT_BYTES,'object');
  run(toolchain,toolchain.tools.cc.invocation,['-Wl,--build-id=none','-Wl,-z,noexecstack',obj,...objects,'-o',exe]);
  const executable=readBoundedElf(exe,MAX_LINKED_BYTES,'executable');
  const stack=run(toolchain,toolchain.tools.readelf.invocation,['-W','-l',exe]).toString().split('\n').filter(s=>s.trim().startsWith('GNU_STACK'));
  if(stack.length!==1||!/\bRW\b/.test(stack[0])||/\bRWE\b/.test(stack[0]))throw Error('E_NAMESPACE_STACK: non-executable stack required');
  return executable.toString('base64');
 });
}

const deny=(s)=>{throw Error('E_NAMESPACE_PROFILE: '+s)};
const sha=s=>createHash('sha256').update(s,'utf8').digest('hex');
const name='[A-Za-z_][A-Za-z0-9_]{0,127}';
const namespace=name+'(?:\\.'+name+')*';
const header='schema_version = "2"\\n\\[project\\]\\nroot = "\\."\\n';
const pathRe=/^src\/[A-Za-z0-9_-]{1,120}\.(?:ores|atto)$/;
function bounded(s,limit){
  if(typeof s!=='string'||s.length>limit||!s.isWellFormed()||Buffer.byteLength(s)>limit||s.includes('\0'))deny('source budget');
  return s;
}
function exactMatch(re,s){const m=re.exec(s);if(!m||m[0]!==s)deny('unsupported syntax');return m;}
function providerManifest(s){
  bounded(s,65536);
  const m=exactMatch(new RegExp('^'+header+'\\[packages\\.('+name+')\\]\\nfiles = \\[([\\s\\S]*)\\]\\n$'),s);
  const raw=m[2].trim().replace(/,$/,'');
  const files=raw.split(',').map(x=>exactMatch(/^"([^"]+)"$/,x.trim())[1]);
  if(files.length<1||files.length>128||new Set(files).size!==files.length||files.some(x=>!pathRe.test(x)))deny('inventory paths');
  return {packageName:m[1],files:files.sort()};
}
function consumerManifest(s){
  bounded(s,65536);
  const m=exactMatch(new RegExp('^'+header+'\\[packages\\.('+name+')\\]\\nfiles = \\["src/main\\.ores"\\]\\n\\[namespace_dependencies\\.('+name+')\\]\\nmanifest = "\\.\\./('+name+')/\\.ores\\.pkg\\.toml"\\npackage = "('+name+')"\\nmanifest_sha256 = "([a-f0-9]{64})"\\nsources_sha256 = "([a-f0-9]{64})"\\n$'),s);
  if(m[3]!==m[4])deny('manifest locator');
  return {consumer:m[1],alias:m[2],packageName:m[4],manifestPin:m[5],sourcesPin:m[6]};
}
function classify(source){
  const m=exactMatch(new RegExp('^(?:namespace ('+namespace+');\\n)?(pub fnc ('+name+')\\(([^\\n()]*)\\): int \\{ return ([^\\n{};]+); \\})\\n$'),source);
  const params=m[4]===''?[]:m[4].split(', ');
  if(params.length>4)throw Error('E_NAMESPACE_ARITY: runtime parameter budget');
  if(params.some(p=>!new RegExp('^int '+name+'$').test(p))||new Set(params).size!==params.length)deny('exact integer parameters required');
  if(!/^[A-Za-z_0-9+*() -]{1,1024}$/.test(m[5]))deny('closed integer expression required');
  return {namespace:m[1]??null,declaration:m[2],symbol:m[3],arity:params.length};
}
function consumerSource(source){
  bounded(source,65536);
  const m=exactMatch(new RegExp('^namespace '+namespace+';\\nimport namespace ('+namespace+') as ('+name+') from "('+name+')";\\npub fnc main\\(\\): void \\{\\n([\\s\\S]*)  return;\\n\\}\\n$'),source);
  const lines=m[4].split('\n');
  if(lines.pop()!==''||!lines.length||lines.length>128)deny('consumer calls');
  const calls=lines.map(line=>{
    const x=exactMatch(new RegExp('^  stdio\\.println\\(('+name+')\\.('+name+')\\(([^;{}\\n]*)\\)\\);$'),line);
    if(x[1]!==m[2])deny('foreign alias');
    const args=x[3]===''?[]:x[3].split(',');
    if(args.length>4||args.some(a=>!a.trim()||a.length>1024||!/^[0-9+*() -]+$/.test(a)))deny('closed integer argument required');
    return {symbol:x[2],args};
  });
  return {namespace:m[1],alias:m[3],calls};
}


export class CraneliftV3Adapter {
  #prior=new Map();#domain=null;#linked=null;#linkKey=null;#args=new Map();
  build({consumer,consumerManifest:cm,providerManifest:pm,sources}={}){
    const dep=consumerManifest(cm),pkg=providerManifest(pm),selector=consumerSource(consumer);
    if(dep.alias!==selector.alias||dep.packageName!==pkg.packageName||sha(pm)!==dep.manifestPin)deny('manifest pin or identity mismatch');
    if(!(sources instanceof Map)||sources.size!==pkg.files.length)deny('inventory size');
    const snapshot=new Map();let total=0;
    for(const p of pkg.files){
      const source=bounded(sources.get(p),65536);total+=Buffer.byteLength(source);
      if(total>4*1024*1024)deny('inventory budget');
      snapshot.set(p,source);
    }
    const inventory=[...snapshot].map(([p,s])=>p+'\n'+sha(s)+'\n').join('');
    if(sha(inventory)!==dep.sourcesPin)deny('source pin mismatch');
    const toolchain=toolchainIdentity(process.env.ATTO_CRANELIFT_DRIVER,process.env.PATH);
    const driver=toolchain.driver;
    // Manifest identity excludes source body pin so a repinned body edit
    // retains domain. Include consumer identity and namespace selection.
    const domain=sha(JSON.stringify([dep.consumer,dep.alias,dep.manifestPin,selector.namespace,toolchain]));
    const prior=domain===this.#domain?this.#prior:new Map(),next=new Map(),exports=new Map();
    let classified=0,classificationReused=0,compiled=0,artifactReused=0,objectBytes=0;
    const charge=entry=>{
      if(entry.bytes>MAX_OBJECT_CACHE_BYTES-objectBytes)throw Error('E_ARTIFACT_BUDGET: aggregate object cache exceeds limit');
      objectBytes+=entry.bytes;
    };
    for(const [p,source] of snapshot){
      let entry=prior.get(p);
      if(entry?.source===source)classificationReused++;
      else {entry={source,info:classify(source),code:null};classified++;}
      if(entry.info.namespace===selector.namespace){
        if(exports.has(entry.info.symbol))deny('duplicate selected symbol');
        // Actual Atto scalar compiler, not a host evaluator. Stage output
        // before updating any memo; failed validation cannot publish it.
        if(entry.code===null){entry={...entry,...compile(toolchain,source,entry.info.namespace,entry.info.symbol,entry.info.arity)};compiled++;}
        else artifactReused++;
        charge(entry);exports.set(entry.info.symbol,entry);
      }
      next.set(p,entry);
    }
    let argumentCompiled=0,argumentReused=0;
    const nextArgs=new Map(),calls=[];
    for(const {symbol,args} of selector.calls){
      if(!exports.has(symbol))throw Error('E_NAMESPACE_SYMBOL: unavailable selected public symbol '+symbol);
      if(args.length!==exports.get(symbol).info.arity)throw Error('E_NAMESPACE_ARITY: incompatible selected call');
      const names=args.map(expr=>{
        const name='arg'+nextArgs.size;
        let entry=domain===this.#domain?this.#args.get(name):null;
        if(entry?.expr===expr)argumentReused++;
        else{
          entry={expr,...compile(toolchain,'namespace '+selector.namespace+';\npub fnc '+name+'(): int { return '+expr+'; }\n',selector.namespace,name,0,'argument_')};
          argumentCompiled++;
        }
        charge(entry);nextArgs.set(name,entry);return name;
      });
      calls.push({symbol,args:names});
    }
    const key=sha(JSON.stringify([calls,calls.map(c=>[c.symbol,exports.get(c.symbol).digest]),[...nextArgs].map(([name,e])=>[name,e.expr,e.digest])]));
    const hit=domain===this.#domain&&key===this.#linkKey;
    const code=hit?this.#linked:link(toolchain,calls,exports,nextArgs);
    const relinked=hit?0:1;
    // Recheck before publishing even on a warm hit. The trusted toolchain
    // must stay immutable; this catches persistent replacement, not a hostile ABA.
    if(!sameToolchain(toolchain,toolchainIdentity(process.env.ATTO_CRANELIFT_DRIVER,process.env.PATH)))throw Error('E_TOOLCHAIN_IDENTITY: toolchain changed during build');
    this.#domain=domain;this.#prior=next;this.#linked=code;this.#linkKey=key;this.#args=nextArgs;
    return {code,classified,classificationReused,compiled,artifactReused,relinked,domain,argumentCompiled,argumentReused,objectBytes,driverSha256:driver.digest};
  }
}
