// Bounded concurrent quota/physical reservation retirement model.
function verify() {
  // Bounded abstract atomic events. Independent quota and physical caps.
  // Two slots, two generations per slot. Physical evidence is truthful.
  const cap=3, physicalCap=4;
  const initial={charged:0,reserved:0,slots:Array.from({length:2},()=>({gen:0,phase:"free",c:0,p:0,allocated:false,loan:false}))};
  const key=s=>JSON.stringify(s);
  function invariant(s){
    let c=0,p=0;
    for(const x of s.slots){
      if(x.phase!=="free"){c+=x.c;p+=x.p;}
      if(x.phase==="free"&&(x.allocated||x.loan))return "released before physical settlement";
      if(x.loan&&!x.allocated)return "loan without physical storage";
    }
    if(c!==s.charged||p!==s.reserved)return "ledger differs from outstanding obligations";
    if(c>cap||p>physicalCap||c<0||p<0)return "quota overcommit";
    return null;
  }
  function* steps(s,mutant){
    for(let i=0;i<s.slots.length;i++){
      const x=s.slots[i];
      const put=(patch,dc=0,dp=0)=>({...s,charged:s.charged+dc,reserved:s.reserved+dp,slots:s.slots.map((v,j)=>i===j?{...v,...patch}:v)});
      const release=(patch={})=>put({phase:"free",c:0,p:0,allocated:false,loan:false,...patch},-x.c,-x.p);
      if(x.phase==="free"&&x.gen<2){
        for(const [c,p] of [[2,2],[1,3],[1,2]]){
          if((s.charged+c<=cap||mutant==="ignore_charge")&&(s.reserved+p<=physicalCap||mutant==="ignore_physical"))
            yield [`reserve ${i}:${x.gen+1}`,put({gen:x.gen+1,phase:"pending",c,p},c,p)];
        }
      }
      if(x.phase==="pending"){
        yield ["allocation_success",put({phase:"live",allocated:true})];
        yield ["allocation_failure",release()];
        yield ["cancel_pending",mutant==="cancel_releases"?put({phase:"cancel_pending"},-x.c,-x.p):put({phase:"cancel_pending"})];
      }
      if(x.phase==="cancel_pending"){
        yield ["late_allocation_success",put({phase:"retiring",allocated:true})];
        yield ["definitive_allocation_failure",release()];
      }
      if(x.phase==="live"){
        yield ["device_submit",put({phase:"device",loan:true})];
        yield ["retire",put({phase:"retiring"})];
      }
      if(x.phase==="device"){
        yield ["fence",put({phase:"live",loan:false})];
        yield ["retire_device",put({phase:"retiring_device"})];
      }
      if(x.phase==="retiring_device"){
        yield ["fence",put({phase:"retiring",loan:false})];
        if(mutant==="early_cleanup")yield ["cleanup_while_loaned",release({allocated:true,loan:true})];
      }
      if(x.phase==="retiring"){
        yield ["cleanup_ack",release()];
        if(mutant==="double_refund")yield ["duplicate_refund",put({},-x.c,-x.p)];
      }
      if(x.gen>1&&x.phase!=="free")
        yield ["old_generation_ack",mutant==="stale_ack"&&x.phase==="retiring"?release({allocated:true}):s];
    }
  }
  function explore(mutant){
    const q=[initial],seen=new Map([[key(initial),null]]);let edges=0,staleRejected=0;
    for(let j=0;j<q.length;j++){
      const s=q[j];
      for(const [op,n] of steps(s,mutant)){
        edges++;if(op==="old_generation_ack"&&n===s)staleRejected++;
        const bad=invariant(n);
        if(bad){const trace=[op];let k=key(s);while(seen.get(k)){const [prev,event]=seen.get(k);trace.push(event);k=prev;}return {bad,trace:trace.reverse()};}
        const k=key(n);if(!seen.has(k)){seen.set(k,[key(s),op]);q.push(n);}
      }
    }
    return {states:q.length,edges,staleRejected};
  }
  const baseline=explore();
  if(baseline.bad)throw Error(JSON.stringify(baseline));
  const mutants={};
  for(const m of ["ignore_charge","ignore_physical","cancel_releases","early_cleanup","stale_ack","double_refund"]){
    const r=explore(m);if(!r.bad)throw Error("undetected mutant "+m);mutants[m]=r;
  }
  return {baseline,mutants};
}
console.log(JSON.stringify(verify(),null,2));
