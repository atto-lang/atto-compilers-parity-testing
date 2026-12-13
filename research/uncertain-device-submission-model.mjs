// Reference model: uncertain GPU submission outcomes, no physical device or scheduler refinement.
// One allocation, two row bits, two loan slots, three nonwrapping tickets, one relocation.
// Acceptance is nondeterministic at begin; definitive no-work evidence is trustworthy.
function verify() {
  // Bounded one-allocation model. The device acceptance choice is hidden from
  // the host until evidence arrives. Submit starts at most one work item.
  const initial={open:true,epoch:0,next:1,slots:[null,null],work:[]};
  const key=s=>JSON.stringify(s);
  const conflict=(a,b)=>Boolean(a.mask&b.mask)&&(a.write||b.write);
  function invariant(s){
    const loans=s.slots.filter(Boolean);
    if(!s.open&&(loans.length||s.work.length))return "allocation closed with loan/work";
    if(loans.some(x=>x.epoch!==s.epoch))return "loan crossed allocation epoch";
    if(loans.length===2&&conflict(loans[0],loans[1]))return "overlapping mutable loans";
    if(new Set(loans.map(x=>x.ticket)).size!==loans.length)return "ticket reused";
    for(const ticket of s.work){
      const loan=loans.find(x=>x.ticket===ticket);
      if(!loan||!["pending","uncertain","accepted"].includes(loan.phase))return "possible device work lost its loan";
    }
    for(const loan of loans)if(loan.phase==="accepted"&&!s.work.includes(loan.ticket))return "accepted work absent";
  }
  function* transitions(s,mutant){
    if(!s.open)return;
    const loans=s.slots.filter(Boolean);
    const set=(i,loan,extra={})=>({...s,...extra,slots:s.slots.map((x,j)=>j===i?loan:x)});
    if(!loans.length||mutant==="close")yield ["close",{...s,open:false}];
    if(s.epoch<1&&(!loans.length||mutant==="relocate"))yield ["relocate",{...s,epoch:s.epoch+1}];
    for(let i=0;i<2;i++){
      const x=s.slots[i];
      if(!x){
        if(s.next>3)continue;
        for(const mask of [1,2,3])for(const write of [false,true]){
          const loan={ticket:s.next,epoch:s.epoch,mask,write,phase:"reserved",cancel:false};
          if(loans.some(y=>conflict(loan,y)))continue;
          yield ["reserve",set(i,loan,{next:s.next+1})];
        }
      }else if(x.phase==="reserved"){
        yield ["cancel_before_submit",set(i,null)];
        for(const accepted of [false,true]){
          yield [accepted?"begin_device_accepts":"begin_device_declines",set(i,{...x,phase:"pending"},{work:accepted?[...s.work,x.ticket].sort():s.work})];
        }
      }else{
        const working=s.work.includes(x.ticket);
        if(!x.cancel)yield ["cancel_after_begin",set(i,mutant==="cancel"?null:{...x,cancel:true})];
        if(x.phase==="pending")yield ["unknown_outcome",set(i,mutant==="unknown"?null:{...x,phase:"uncertain"})];
        if(x.phase==="pending"||x.phase==="uncertain"){
          if(working)yield ["acceptance_report",set(i,{...x,phase:"accepted"})];
          if(!working||mutant==="false_no_work")yield ["definitive_no_work",set(i,null)];
        }
        for(let ticket=1;ticket<s.next;ticket++){
          if(ticket===x.ticket&&working){
            yield [x.phase==="accepted"?"complete":"complete_before_acceptance_report",set(i,null,{work:s.work.filter(t=>t!==ticket)})];
          }else if(ticket!==x.ticket&&mutant==="stale"){
            yield ["wrong_ticket",set(i,null,{work:s.work.filter(t=>t!==ticket)})];
          }else if(ticket!==x.ticket)yield ["stale_rejected",s];
        }
      }
    }
  }
  function explore(mutant){
    const queue=[initial], parents=new Map([[key(initial),null]]), counts={};
    let edges=0;
    for(let j=0;j<queue.length;j++){
      const s=queue[j];
      for(const [op,next] of transitions(s,mutant)){
        edges++;counts[op]=(counts[op]||0)+1;
        const bad=invariant(next);
        if(bad){
          const trace=[op];let k=key(s);
          while(parents.get(k)){const [prev,event]=parents.get(k);trace.push(event);k=prev;}
          return {bad,trace:trace.reverse()};
        }
        const k=key(next);if(!parents.has(k)){parents.set(k,[key(s),op]);queue.push(next);}
      }
    }
    return {states:queue.length,edges,counts};
  }
  const baseline=explore();
  if(baseline.bad)throw Error(baseline.bad);
  for(const op of ["unknown_outcome","complete_before_acceptance_report","definitive_no_work","cancel_after_begin","stale_rejected"])if(!baseline.counts[op])throw Error("missing coverage "+op);
  const mutants={};
  for(const m of ["close","relocate","cancel","unknown","false_no_work","stale"]){
    const result=explore(m);if(!result.bad)throw Error("missed "+m);mutants[m]=result;
  }
  return {baseline,mutants};
}
console.log(JSON.stringify(verify(),null,2));
