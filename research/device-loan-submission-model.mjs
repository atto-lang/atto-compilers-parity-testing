// Research model only: bounded, no real device or runtime refinement.
// Assumes submission outcome is linearized and a definitive failure means no hardware work.
function verify(){
 // Small abstract model, one allocation, two possibly conflicting row loans,
 // nonwrapping tickets, submission failure, cancellation and completion.
 const masks=[1,2,3], maxTicket=3;
 const initial={live:true,epoch:0,next:1,slots:[null,null],work:[]};
 const key=s=>JSON.stringify(s);
 const conflict=(a,b)=>Boolean(a.mask&b.mask)&&(a.write||b.write);
 function invariant(s){
  const active=s.slots.filter(Boolean);
  if(!s.live&&(active.length||s.work.length))return "live resource after close";
  if(active.some(a=>a.epoch!==s.epoch))return "loan survived relocation";
  if(active.length===2&&conflict(active[0],active[1]))return "conflicting loans";
  if(new Set(active.map(a=>a.ticket)).size!==active.length)return "duplicate ticket";
  const work=active.filter(a=>a.phase==="running"||a.phase==="cancelled").map(a=>a.ticket).sort();
  if(JSON.stringify(work)!==JSON.stringify(s.work))return "device work not covered";
 }
 function* steps(s,mutant){
  if(!s.live)return;
  const active=s.slots.filter(Boolean);
  const set=(i,loan,extra={})=>({...s,...extra,slots:s.slots.map((v,j)=>i===j?loan:v)});
  if(!active.length||mutant==="close")yield ["close",{...s,live:false}];
  if(s.epoch<1&&(!active.length||mutant==="resize"))yield ["resize",{...s,epoch:s.epoch+1}];
  for(let i=0;i<2;i++){
   const a=s.slots[i];
   if(!a){
    if(s.next>maxTicket)continue;
    for(const mask of masks)for(const write of [false,true])for(const phase of ["host","reserved"]){
     const loan={ticket:s.next,epoch:s.epoch,mask,write,phase};
     if(mutant!=="overlap"&&active.some(b=>conflict(loan,b)))continue;
     yield ["admit",set(i,loan,{next:s.next+1})];
    }
   }else if(a.phase==="host")yield ["release",set(i,null)];
   else if(a.phase==="reserved"){
    yield ["submit",set(i,{...a,phase:"running"},{work:[...s.work,a.ticket].sort()})];
    yield ["submit_failure",set(i,null)];
    yield ["cancel_before_submit",set(i,null)];
   }else{
    if(a.phase==="running")yield ["cancel",set(i,mutant==="cancel"?null:{...a,phase:"cancelled"})];
    if(mutant==="late_failure")yield ["late_submit_failure",set(i,null)];
    for(let t=1;t<s.next;t++){
     if(t===a.ticket||mutant==="stale")yield ["complete",set(i,null,{work:s.work.filter(x=>x!==t)})];
     else yield ["stale_rejected",s];
    }
   }
  }
 }
 function explore(mutant){
  const queue=[initial], parents=new Map([[key(initial),null]]), counts={};
  let edges=0;
  for(let head=0;head<queue.length;head++){
   const s=queue[head];
   for(const [op,n] of steps(s,mutant)){
    edges++;counts[op]=(counts[op]||0)+1;
    const bad=invariant(n);
    if(bad){const trace=[op];let k=key(s);while(parents.get(k)){const [parent,step]=parents.get(k);trace.push(step);k=parent;}return {bad,trace:trace.reverse()};}
    const k=key(n);if(!parents.has(k)){parents.set(k,[key(s),op]);queue.push(n);}
   }
  }
  return {states:queue.length,edges,counts};
 }
 const baseline=explore();
 if(baseline.bad||!baseline.counts.submit_failure||!baseline.counts.stale_rejected||!baseline.counts.cancel)throw Error("baseline or coverage failed");
 const mutants={};for(const m of ["overlap","close","resize","cancel","stale","late_failure"]){const r=explore(m);if(!r.bad)throw Error("missed "+m);mutants[m]=r;}
 return {baseline,mutants};
}
console.log(JSON.stringify(verify(),null,2));
