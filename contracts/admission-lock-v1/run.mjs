import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const dir=fileURLToPath(new URL('.',import.meta.url));const temp=mkdtempSync(join(tmpdir(),'admission-lock-'));
const MAX=(1n<<64n)-1n, values=[0n,MAX-1n,MAX],orders=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
const rows=[];const other=x=>x===MAX?0n:x+1n;
for(const r of values)for(const g of values)for(const v of values)for(let flags=0;flags<8;flags++)for(let fail=0;fail<4;fail++)for(let snap=0;snap<8;snap++)for(let order=0;order<6;order++){
  rows.push([r,g,v,snap&1?other(g):g,snap&2?other(v):v,snap&4?other(g):g,snap&4?other(v):v,flags,fail,order,0]);
}
for(let i=0;i<4096;i++)rows.push([0n,0n,0n,0n,0n,0n,0n,1,0,6,0]);
const mutations=[[0n,0n,0n,0n,1n,0n,1n,1,0,4,1], [0n,0n,0n,0n,0n,1n,1n,1,0,0,2], [0n,0n,MAX,0n,MAX,0n,MAX,1,0,4,3], [0n,0n,MAX,0n,MAX,0n,MAX,1,0,4,4], [0n,0n,0n,0n,1n,0n,1n,1,0,0,5]];
const expected=(row,seq)=>{let [rank,g,v,ga,va,gb,vb,flags,fail]=row,child=0n,f=Boolean(flags&2),o=Boolean(flags&4);const result=[];
 for(const id of seq){let status=4;if(id===2){f=true;if(v!==MAX)v+=1n;}else if(!(flags&1)||f||o||(fail&(1<<id)))status=1;else if(g!==[ga,gb][id]||v!==[va,vb][id])status=2;else if([rank,g,v].includes(MAX))status=3;else{status=0;g+=1n;v+=1n;child=rank+1n;o=true;}result.push(id,status,g,v,child,+f,+o);}return result.map(String).join(' ');};
function run(cmd,args,input){const r=spawnSync(cmd,args,{cwd:dir,input,encoding:'utf8',maxBuffer:128*1024*1024,timeout:90000,env:{...process.env,UBSAN_OPTIONS:'halt_on_error=1'}});if(r.error||r.status!==0)throw Error(`${cmd} ${r.error??r.status}: ${r.stderr}`);return r.stdout;}
try{
 run('g++',['-std=c++20','-O2','-Wall','-Wextra','-Werror','-pthread','reference.cpp','-o',join(temp,'gcc')]);
 run('clang++',['-std=c++20','-O1','-g','-Wall','-Wextra','-Werror','-pthread','-fsanitize=undefined','-fno-sanitize-recover=all','reference.cpp','-o',join(temp,'clang')]);
 run('javac',['-d',temp,'Reference.java']);
 const all=[...rows,...mutations],input=all.map(r=>r.join(' ')).join('\n')+'\n';
 for(const [cmd,args] of [[join(temp,'gcc'),[]],[join(temp,'clang'),[]],['java',['-cp',temp,'Reference']]]){
   const out=run(cmd,args,input).trim().split('\n');assert.equal(out.length,all.length);const raceOrders=new Set();let admissions=0;
   for(let i=0;i<out.length;i++){const line=out[i].trim(),parts=line.split(' '),row=all[i];assert.equal(parts.length,21);const seq=[+parts[0],+parts[7],+parts[14]];assert.deepEqual([...seq].sort(),[0,1,2]);if(row[9]<6)assert.deepEqual(seq,orders[row[9]]);if(i<rows.length){assert.equal(line,expected(row,seq),`baseline ${i}`);if(row[9]===6){raceOrders.add(seq.join(''));admissions+= [parts[1],parts[8],parts[15]].filter(s=>s==='0').length;}}else assert.notEqual(line,expected(row,seq),`undetected mutant ${row[10]}`);}
   console.log(JSON.stringify({configuration:cmd.split('/').pop(),forced:rows.length-4096,freeRaces:4096,baseline:rows.length,transitions:rows.length*3,mutationsDetected:mutations.length,observedFreeOrders:[...raceOrders].sort(),freeAdmissions:admissions}));
 }
}finally{rmSync(temp,{recursive:true,force:true});}
