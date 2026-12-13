// Bounded optimistic dual quota counter model. Atomic pair/version CAS is abstract.
function verify(){
  // Release eligibility is established separately; atomic pair/version CAS is abstract.
  const cap=3,physicalCap=4, requests=[[2,2],[2,2],[1,3]];
  const initial={c:0,p:0,v:0,ops:requests.map(()=>({phase:"new",snap:null}))};
  const key=s=>JSON.stringify(s);
  function inv(s){
    let c=0,p=0;
    for(let i=0;i<s.ops.length;i++)if(["held","release_snapshot"].includes(s.ops[i].phase)){c+=requests[i][0];p+=requests[i][1];}
    if(s.c!==c||s.p!==p)return "counter pair differs from committed reservations";
    if(s.c<0||s.p<0||s.c>cap||s.p>physicalCap)return "counter cap exceeded";
  }
  function* steps(s,mutant){
    for(let i=0;i<requests.length;i++){
      const x=s.ops[i], [c,p]=requests[i];
      const put=(op,ledger={})=>({...s,...ledger,ops:s.ops.map((y,j)=>i===j?op:y)});
      if(x.phase==="new"){
        const admit=(mutant==="ignore_charge"||s.c+c<=cap)&&(mutant==="ignore_physical"||s.p+p<=physicalCap);
        yield [`read ${i}`,put({phase:admit?"reserve_snapshot":"denied",snap:admit?[s.c,s.p,s.v]:null})];
      } else if(x.phase==="held"){
        yield [`release read ${i}`,put({phase:"release_snapshot",snap:[s.c,s.p,s.v]})];
      } else if(x.phase==="reserve_snapshot"||x.phase==="release_snapshot"){
        const release=x.phase==="release_snapshot";
        const [sc,sp,sv]=x.snap;
        if(sv!==s.v&&mutant!=="stale_commit"){
          yield [`retry ${i}`,put({phase:release?"held":"new",snap:null})];
        }else{
          const nc=sc+(release?-c:c),np=sp+(release?-p:p);
          yield [`commit ${i}`,put({phase:release?"done":"held",snap:null},{c:nc,p:mutant==="split_publish"?s.p:np,v:s.v+1})];
        }
      }
    }
  }
  function explore(mutant){
    const queue=[initial],seen=new Map([[key(initial),null]]);let edges=0,retries=0,terminals=0;
    for(let i=0;i<queue.length;i++){
      const s=queue[i];
      if(s.ops.every(x=>x.phase==="done"||x.phase==="denied"))terminals++;
      for(const [op,n] of steps(s,mutant)){
        edges++;if(op.startsWith("retry"))retries++;
        const bad=inv(n);
        if(bad){const trace=[op];let k=key(s);while(seen.get(k)){const [prev,event]=seen.get(k);trace.push(event);k=prev;}return {bad,trace:trace.reverse()};}
        const k=key(n);if(!seen.has(k)){seen.set(k,[key(s),op]);queue.push(n);}
      }
    }
    return {states:queue.length,edges,retries,terminals};
  }
  const baseline=explore();if(baseline.bad||!baseline.retries||!baseline.terminals)throw Error(JSON.stringify(baseline));
  const mutants={};for(const m of ["stale_commit","split_publish","ignore_charge","ignore_physical"]){const r=explore(m);if(!r.bad)throw Error("missed "+m);mutants[m]=r;}
  return {baseline,mutants};
}
console.log(JSON.stringify(verify(),null,2));
