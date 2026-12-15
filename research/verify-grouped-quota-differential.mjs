import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
const [forge,llvm,wasm]=process.argv.slice(2);
if(!forge||!llvm||!wasm)throw Error('usage: script <Forge include> <LLVM src/main/cpp> <Wasm runtime/layout_quota.c>');
const cpp=fileURLToPath(new URL('./grouped_quota_differential.cpp',import.meta.url));
const dir=mkdtempSync(join(tmpdir(),'atto-quota-differential-'));
try {
  for(const opt of ['-O0','-O2']){
    const native=join(dir,'native'),binary=join(dir,'quota.wasm');
    execFileSync(process.env.CXX||'c++',['-std=c++17',opt,'-Wall','-Wextra','-Wpedantic','-Werror','-fsanitize=address,undefined','-fno-omit-frame-pointer','-no-pie',`-I${forge}`,`-I${llvm}`,cpp,'-o',native],{stdio:'inherit'});
    execFileSync(process.env.CLANG||'clang',['--target=wasm32','-nostdlib',opt,'-Wall','-Wextra','-Werror','-Wl,--no-entry','-Wl,--export=layout_quota_admits',wasm,'-o',binary],{stdio:'inherit'});
    const {instance}=await WebAssembly.instantiate(readFileSync(binary));
    const admit=instance.exports.layout_quota_admits;
    const records=execFileSync(native,['--records'],{encoding:'utf8',maxBuffer:16*1024*1024}).trim().split('\n');
    assert.equal(records.length,18348);
    for(const line of records){
      const parts=line.split(' ');assert.equal(parts.length,5);
      const [extent,alignment,quota,profile,actual]=parts.map(BigInt);
      const rounded=(extent+alignment-1n)/alignment*alignment;
      const expected=Number((profile===0n?extent:rounded)<=quota);
      assert.equal(Number(actual),expected);
      assert.equal(admit(extent,Number(alignment),quota,Number(profile)),expected);
    }
    console.log(`GROUPED_THREE_BACKEND_QUOTA_PASS ${opt} decisions=${records.length}`);
  }
} finally {rmSync(dir,{recursive:true,force:true});}
