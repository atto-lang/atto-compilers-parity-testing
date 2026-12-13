import {readFileSync} from 'node:fs';import assert from 'node:assert/strict';
const mode=Number(process.argv[3]);let execute=(m,f,op,n,stage)=>{
 const bit=2**n;let a=m,b=m,c=m,r=0;
 if(op===1&&(m&bit)){r=1;for(let j=0;j<7;j++){let k=j;while(k!==0&&k!==n)k=Math.floor((k-1)/2);if(k===n&&(m&(2**j))&&(mode!==6||j===n))f|=2**j;}}
 if(op===0&&n!==0&&!(m&bit)){const parent=2**Math.floor((n-1)/2);if(((m&parent)||mode===7)&&(!(f&parent)||mode===1)){
  a|=bit;if(stage!==1){b|=bit;if(stage!==2)c|=bit;}if(stage===0)r=1;else{if(mode!==2)a=m;if(mode!==3)b=m;if(mode!==4)c=m;if(mode===5){let sib=2**(n%2?n+1:n-1);a&=~sib;b&=~sib;c&=~sib;}}
 }}return [r,a,b,c,f];};
if(process.argv[2]!=='js'){const module=new WebAssembly.Module(readFileSync(process.argv[2]));assert.deepEqual(WebAssembly.Module.imports(module),[]);const fn=new WebAssembly.Instance(module).exports.transition;execute=(...args)=>{let x=fn(...args,mode);return [x&1n,(x>>1n)&127n,(x>>8n)&127n,(x>>15n)&127n,(x>>22n)&127n]};}
for(const line of readFileSync(0,'utf8').trimEnd().split('\n'))console.log(execute(...line.split(' ').map(Number)).join(' '));
