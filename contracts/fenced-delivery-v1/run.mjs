import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const root=dirname(fileURLToPath(import.meta.url)),dir=mkdtempSync(join(tmpdir(),'atto-fenced-'));
const max=(1n<<64n)-1n,values=[0n,1n,2n,max-1n,max];
function oracle([p,g,s,a,op,rg,rs]){
 const old=[0,p,g,s,a];if(rg!==g)return old;
 if(op===0&&p===0&&!a&&s<max)return [1,p,g,s+1n,1];
 if((op===1||op===2)&&a&&rs===s)return [op===1&&p===0?2:1,p,g,s,0];
 if(op===3&&p===0)return [1,1,g,s,a];
 if(op===4&&p===1&&!a)return [1,2,g,s,0];
 if(op===5&&p===2&&g<max)return [1,0,g+1n,0n,0];return old;
}
const vectors=[];for(let p=0;p<3;p++)for(const g of values.slice(1))for(const s of values)for(let a=0;a<2;a++){
 if(a&&(p===2||s===0n))continue;
 for(let op=0;op<8;op++)for(const rg of values)for(const rs of values)vectors.push([p,g,s,a,op,rg,rs]);
}
const expected=vectors.map(v=>oracle(v).join(' '));const hash=x=>createHash('sha256').update(x).digest('hex');
assert.equal(vectors.length,18400);assert.equal(hash(expected.join('\n')+'\n'),'fc8e3229e228e56ab583184219d389efc143b7445d1da051158dc1a20c96ed6d');
function run(cmd,args,input){const r=spawnSync(cmd,args,{cwd:root,input,encoding:'utf8',timeout:120000,maxBuffer:64*1024*1024});if(r.status!==0||r.error||r.stderr)throw Error(`${cmd}: ${r.status} ${r.error??''} ${r.stderr}`);return r.stdout;}
const modes={};function check(name,execute){let mismatches=[];for(let m=0;m<=6;m++){const actual=execute(m);assert.equal(actual.length,expected.length);const count=actual.reduce((n,x,i)=>n+(x!==expected[i]),0);assert.ok(m===0?count===0:count>0,`${name} mutant ${m} count ${count}`);mismatches.push(count);}assert.deepEqual(mismatches,[0,256,256,16,80,20,25]);modes[name]=mismatches;console.log(name,JSON.stringify(mismatches));}
try{
 const cli=(cmd,args)=>m=>run(cmd,args,vectors.map(v=>[...v,m].join(' ')).join('\n')+'\n').trimEnd().split('\n');
 for(const [name,cc,flags] of [['gcc','gcc',[]],['clang-ubsan','clang',['-fsanitize=undefined','-fno-sanitize-recover=all']]]){const path=join(dir,name);run(cc,['-std=c11','-O2','-Wall','-Wextra','-Werror',...flags,'reference.c','-o',path]);check(name,cli(path,[]));}
 run('javac',['-d',dir,'Reference.java']);check('java',cli('java',['-cp',dir,'Reference']));
 const wasm=join(dir,'ref.wasm');run('clang',['--target=wasm32','-O2','-nostdlib','-Wl,--no-entry','-Wl,--export=step','-Wl,--export=get_gen','-Wl,--export=get_seq','-Wl,--export=get_phase','-Wl,--export=get_active','reference.c','-o',wasm]);
 const bytes=readFileSync(wasm),{instance}=await WebAssembly.instantiate(bytes),w=instance.exports;
 check('wasm',m=>vectors.map(v=>[w.step(...v,m),w.get_phase(),BigInt.asUintN(64,w.get_gen()),BigInt.asUintN(64,w.get_seq()),w.get_active()].join(' ')));
 console.log(JSON.stringify({scope:'HOST_REFERENCE_ONLY',vectors:vectors.length,baseline:vectors.length*4,mutations:vectors.length*24,modes,expected_sha256:hash(expected.join('\n')+'\n'),wasm_sha256:hash(bytes)}));
}finally{rmSync(dir,{recursive:true,force:true});}
