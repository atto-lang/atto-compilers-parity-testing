import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const mode=Number(process.argv[3]);
assert.ok(Number.isInteger(mode)&&mode>=0&&mode<=5);
function js(p,g,i,l,op,t,s){
    const b=2**s,same=t===g; let r=0;
    if(op===0&&same&&p===0&&!((mode===3?l:i)&b)){i|=b;l|=b;r=1;}
    else if((op===1||op===5)&&(same||mode===2)&&p!==2&&(l&b)){l^=b;r=op===5&&(p===0||mode===4)?2:1;}
    else if(op===2&&same&&p===0){p=1;r=1;}
    else if(op===3&&same&&p===1&&(l===0||mode===1)){p=2;r=1;}
    else if(op===4&&same&&p===2&&(g!==3||mode===5)){p=0;g=(g+1)%4;i=l=0;r=1;}
    return r*256+p*64+g*16+i*4+l;
}
let execute=js;
if(process.argv[2]!=='js'){
    const m=new WebAssembly.Module(readFileSync(process.argv[2]));
    assert.deepEqual(WebAssembly.Module.imports(m),[]);
    assert.ok(WebAssembly.Module.exports(m).some(e=>e.name==='transition'&&e.kind==='function'));
    const fn=new WebAssembly.Instance(m).exports.transition;
    execute=(...args)=>fn(...args,mode);
}
for(const line of readFileSync(0,'utf8').trimEnd().split('\n'))console.log(execute(...line.split(' ').map(Number)));
