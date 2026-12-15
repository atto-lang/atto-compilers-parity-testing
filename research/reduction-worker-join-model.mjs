// Bounded Node fixed-tree worker join reference. Not a proof of Node or OS scheduling.
// Two planned ranges, sequential launch, trustworthy successful receipt after writes.
function verify(){
  // Two planned ranges; launch may fail after one starts. A trusted worker
  // emits a matching completion only after all its range writes. Terminal
  // events from the worker are delivered before its exit notification.
  const initial={launch:0,stopped:false,launchFailed:false,slots:[null,null],terminal:null};
  const key=s=>JSON.stringify(s);
  function invariant(s){
    if(!s.terminal)return;
    const started=s.slots.filter(Boolean);
    if(started.some(x=>!x.exited))return "terminal returned before started workers exited";
    if(s.terminal==="success"){
      if(s.launchFailed||s.launch!==2)return "published incomplete launch";
      if(started.some(x=>!x.written||x.receipts!==1||x.badReceipt||x.error||x.code!==0))
        return "published incomplete or failed range";
    }
  }
  function* steps(s,mutant){
    if(s.terminal)return;
    if(!s.stopped){
      if(s.launch<2){
        const slots=s.slots.slice();
        slots[s.launch]={written:false,receipts:0,badReceipt:false,error:false,exited:false,code:null};
        yield ["launch",{...s,launch:s.launch+1,slots}];
        yield ["launch_failure",{...s,stopped:true,launchFailed:true}];
      }else yield ["launch_done",{...s,stopped:true}];
    }
    const active=s.slots.filter(Boolean);
    if(s.stopped&&(active.every(x=>x.exited)||mutant==="early_return")){
      const good=!s.launchFailed&&s.launch===2&&active.every(x=>x.exited&&x.code===0&&
        (mutant==="ignore_error"||!x.error)&&
        (mutant==="ignore_missing"||x.receipts>0)&&
        (mutant==="ignore_duplicate"||x.receipts<=1)&&
        (mutant==="ignore_bad"||!x.badReceipt));
      yield ["settle",{...s,terminal:good?"success":"failure"}];
    }
    for(let i=0;i<s.launch;i++){
      const x=s.slots[i];if(x.exited)continue;
      const set=patch=>({...s,slots:s.slots.map((v,j)=>j===i?{...v,...patch}:v)});
      if(!x.written)yield ["write",set({written:true})];
      if(x.receipts<2&&x.written)yield ["valid_receipt",set({receipts:x.receipts+1})];
      if(x.receipts<2)yield ["invalid_receipt",set({receipts:x.receipts+1,badReceipt:true})];
      if(!x.error)yield ["worker_error",set({error:true})];
      for(const code of [0,1])yield ["exit",set({exited:true,code})];
    }
  }
  function explore(mutant){
    const queue=[initial], parents=new Map([[key(initial),null]]);let edges=0,success=0,failure=0;
    for(let j=0;j<queue.length;j++){
      const s=queue[j];if(s.terminal==="success")success++;if(s.terminal==="failure")failure++;
      for(const [op,n] of steps(s,mutant)){
        edges++;const bad=invariant(n);
        if(bad){const trace=[op];let k=key(s);while(parents.get(k)){const [p,e]=parents.get(k);trace.push(e);k=p;}return {bad,trace:trace.reverse()};}
        const k=key(n);if(!parents.has(k)){parents.set(k,[key(s),op]);queue.push(n);}
      }
    }
    return {states:queue.length,edges,success,failure};
  }
  const baseline=explore();if(baseline.bad||!baseline.success||!baseline.failure)throw Error(JSON.stringify(baseline));
  const mutants={};for(const m of ["early_return","ignore_error","ignore_missing","ignore_duplicate","ignore_bad"]){const r=explore(m);if(!r.bad)throw Error("missed "+m);mutants[m]=r;}
  return {baseline,mutants};
}
console.log(JSON.stringify(verify(),null,2));
