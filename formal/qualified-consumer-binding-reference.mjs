// Abstract bounded three-binding reference including link-time provider availability. Not compiler refinement or production package resolution.
function checkConsumerBindings() {
  const aliases=["pkg_a","pkg_b","pkg_c"];
  const providers=["pkg:1:billing:value","pkg:2:billing:value","other:1:billing:value"];
  const perms=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
  const unversioned=p=>p.split(":").filter((_,i)=>i!==1).join(":");
  const compile=(entries,uses,available,mutant="")=>{
    const m=new Map(),ids=new Set();
    for(const [a,p] of entries) {
      if((mutant!=="alias"&&m.has(a))||(mutant!=="identity"&&ids.has(p)))return null;
      m.set(a,p);ids.add(p);
    }
    if(uses.some(a=>!m.has(a)))return null;
    if(mutant!=="unused"&&new Set(uses).size!==m.size)return null;
    const selected=uses.map(a=>m.get(a));
    for(const p of selected){
      if(available.has(p))continue;
      if(mutant==="version"&&[...available].some(q=>unversioned(q)===unversioned(p)))continue;
      return null;
    }
    return selected;
  };
  let cases=0,accepted=0;const witnesses={alias:0,identity:0,unused:0,version:0};
  for(let code=0;code<729;code++){
    let n=code;const entries=[];
    for(let i=0;i<3;i++){const k=n%9;n=Math.floor(n/9);entries.push([aliases[Math.floor(k/3)],providers[k%3]]);}
    for(let u=0;u<8;u++)for(let a=0;a<8;a++){
      const uses=aliases.filter((_,i)=>u&(1<<i)),available=new Set(providers.filter((_,i)=>a&(1<<i)));
      const expected=aliases.every(alias=>entries.filter(e=>e[0]===alias).length===1)
        &&providers.every(p=>entries.filter(e=>e[1]===p).length===1)&&u===7&&a===7;
      for(const order of perms){
        const list=order.map(i=>entries[i]);
        const actual=compile(list,uses,available);
        if((actual!==null)!==expected)throw Error("admission discrepancy");
        if(expected){
          const oracle=uses.map(alias=>entries.find(e=>e[0]===alias)[1]);
          if(JSON.stringify(actual)!==JSON.stringify(oracle))throw Error("wrong binding order");
          accepted++;
        }else for(const mutant of Object.keys(witnesses))if(compile(list,uses,available,mutant)!==null)witnesses[mutant]++;
        cases++;
      }
    }
  }
  if(Object.values(witnesses).some(n=>n===0))throw Error("missing mutation witness");
  return {cases,accepted,rejected:cases-accepted,witnesses};
}
console.log(JSON.stringify(checkConsumerBindings()));
