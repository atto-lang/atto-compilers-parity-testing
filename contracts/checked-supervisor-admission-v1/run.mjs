// HOST_REFERENCE_ONLY: independent BigInt oracle and five execution configurations.
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const root=path.dirname(fileURLToPath(import.meta.url));
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'atto-admission-'));
const MAX=(1n<<64n)-1n, B=[0n,1n,2n,(1n<<63n)-1n,1n<<63n,MAX-1n,MAX];
const digest=x=>createHash('sha256').update(x).digest('hex');
function run(cmd,args,input){
  const r=spawnSync(cmd,args,{cwd:root,input,encoding:'utf8',timeout:120000,maxBuffer:64*1024*1024});
  if(r.error||r.status!==0||r.stderr)throw Error(`${cmd} ${args.join(' ')} failed: ${r.error??r.status}: ${r.stderr}`);
  return r.stdout;
}
const inputs=[], expected=[], statuses=[0,0,0,0];
for(const r of B)for(const g of B)for(const v of B)for(let match=0;match<4;match++)for(let f=0;f<16;f++){
  const eg=(match&1)?g:g^1n, ev=(match&2)?v:v^1n;
  // Independent mathematical oracle uses ordered guards and arbitrary precision.
  const active=(f===1), snapshot=(match===3), fits=[r,g,v].every(x=>x+1n<=MAX);
  const status=!active?1:!snapshot?2:!fits?3:0;
  const result=[r,g,v].map(x=>status===0?x+1n:x);
  inputs.push(`${r} ${g} ${v} ${eg} ${ev} ${f}`);
  expected.push(`${status} ${result.join(' ')}`); statuses[status]++;
}
const oracle=expected.join('\n')+'\n';
try{
  const gcc=path.join(scratch,'gcc'),clang=path.join(scratch,'clang'),wasm=path.join(scratch,'reference.wasm');
  run('gcc',['-std=c11','-O2','-Wall','-Wextra','-Werror','reference.c','-o',gcc]);
  run('clang',['-std=c11','-O2','-Wall','-Wextra','-Werror','-fsanitize=undefined','-fno-sanitize-recover=all','reference.c','-o',clang]);
  run('clang',['--target=wasm32','-O2','-nostdlib','-DFREESTANDING','-Wl,--no-entry','-Wl,--export=admission','-Wl,--export=advance','reference.c','-o',wasm]);
  run('javac',['-d',scratch,'Reference.java']);
  const configurations={gcc:[gcc,[]], 'clang-ubsan':[clang,[]],java:['java',['-cp',scratch,'Reference']],js:[process.execPath,['reference.mjs','js']],wasm:[process.execPath,['reference.mjs','wasm',wasm]]};
  const mismatch={};
  for(const [name,[cmd,args]] of Object.entries(configurations)){
    const counts=[];
    for(let m=0;m<=5;m++){
      const input=inputs.map(x=>`${x} ${m}`).join('\n')+'\n';
      const actual=run(cmd,args,input);if(!actual.endsWith('\n'))throw Error('missing terminal newline');
      const lines=actual.slice(0,-1).split('\n');if(lines.length!==expected.length)throw Error('cardinality mismatch');
      const wrong=lines.reduce((n,x,i)=>n+(x!==expected[i]),0);
      if(m===0&&wrong!==0||m!==0&&wrong===0)throw Error(`${name} mutant ${m} mismatches ${wrong}`);
      counts.push(wrong);
    }
    mismatch[name]=counts;
  }
  const counts=Object.values(mismatch);if(counts.some(x=>x.join(',')!=='0,36,36,36,343,343'))throw Error('mutation count disagreement');

  if(inputs.length!==21952||statuses.join(',')!=='216,20580,1029,127'||digest(oracle)!=='5593c1ef1f403f42aa937fb9d85c87530034b57530a8c7f93663ce72ff0f5af2'||digest(inputs.join('\n')+'\n')!=='05782f55b6ffce92f571e2eb5fdf316c1f0ebadf101b4157c6f5697c78121f52')throw Error('canonical corpus drift');
  console.log(JSON.stringify({scope:'HOST_REFERENCE_ONLY',vectors:inputs.length,baselineComparisons:inputs.length*5,mutationComparisons:inputs.length*25,mutationRunsDetected:25,statuses,oracleSha256:digest(oracle),inputSha256:digest(inputs.join('\n')+'\n'),mismatch,wasmSha256:digest(fs.readFileSync(wasm))},null,2));
}finally{fs.rmSync(scratch,{recursive:true,force:true});}
