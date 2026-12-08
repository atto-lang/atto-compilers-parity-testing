import fs from 'node:fs';
const MAX=(1n<<64n)-1n;
function admission(r,g,v,eg,ev,f,m){
    if (!(f&1) || (f&14)) return 1;
    if ((m!==5 && g!==eg) || (m!==4 && v!==ev)) return 2;
    if ((m!==1 && r===MAX) || (m!==2 && g===MAX) || (m!==3 && v===MAX)) return 3;
    return 0;
}
const [mode,wasm]=process.argv.slice(2);
if (!['js','wasm'].includes(mode)) throw Error('unknown mode');
const exports=mode==='wasm'?(await WebAssembly.instantiate(fs.readFileSync(wasm))).instance.exports:null;
const run=exports?exports.admission:admission;
const advance=exports?exports.advance:(value,status)=>value+(status===0?1n:0n);
const lines=fs.readFileSync(0,'utf8').trimEnd().split('\n');
let out=[];
for(const line of lines){
    const a=line.split(' '); if(a.length!==7)throw Error('arity');
    const [r,g,v,eg,ev]=a.slice(0,5).map(BigInt);
    const s=run(r,g,v,eg,ev,Number(a[5]),Number(a[6]));
    out.push(`${s} ${BigInt.asUintN(64,advance(r,s))} ${BigInt.asUintN(64,advance(g,s))} ${BigInt.asUintN(64,advance(v,s))}`);
}
process.stdout.write(out.join('\n')+'\n');
