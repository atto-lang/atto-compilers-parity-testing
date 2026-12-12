// Bounded reference only; atomic operations, two weak tickets, one reused slot.
// Companion to #115 and atto-spec #689. Does not implement a runtime, memory ordering,
// reference storage reclamation, weak-control-block lifetime or compiler refinement.
function verifyWeakUpgrade(){
 const initial={generation:1,phase:"live",owners:1,tickets:[0,0],held:[0,0],disposed:0};
 // ticket 0: unused, 1: pending, 2: succeeded, 3: rejected, 4: released.
 // All weak handles refer to incarnation 1; owner bit 0 is the original root.
 const copy=s=>({...s,tickets:s.tickets.slice(),held:s.held.slice()});
 const key=s=>JSON.stringify(s);
 const must=(x,m)=>{if(!x)throw Error(m)};
 function edges(s,mutant){
   const out=[];
   const add=(op,i,fn)=>{const t=copy(s);fn(t);out.push({op,i,t});};
   for(let i=0;i<2;i++){
     const bit=2<<i;
     if(s.tickets[i]===0)add("begin",i,t=>{t.tickets[i]=1;});
     if(s.tickets[i]===1)add("upgrade",i,t=>{
       const allowed=(s.generation===1||mutant==="ignore-generation")&&
         ((s.phase==="live"&&s.owners!==0)||(mutant==="resurrect"&&s.phase==="dying"));
       t.tickets[i]=allowed?2:3;
       if(allowed){t.owners|=bit;t.held[i]=s.generation;}
     });
     if(s.tickets[i]===2)add("release",i,t=>{t.tickets[i]=4;t.held[i]=0;t.owners&=~bit;if(!t.owners)t.phase="dying";});
   }
   if(s.owners&1)add("root-release",-1,t=>{t.owners&=~1;if(!t.owners)t.phase="dying";});
   if(s.phase==="dying"||(mutant==="early-dispose"&&s.phase==="live"))add("dispose",-1,t=>{t.phase="dead";t.disposed|=1<<(s.generation-1);});
   if(s.phase==="dead"&&s.generation===1)add("reuse",-1,t=>{t.generation=2;t.phase="live";t.owners=1;});
   return out;
 }
 function check(s,e){
   const {op,i,t}=e;
   must((t.phase==="live")===Boolean(t.owners),"liveness/ownership mismatch");
   must(!(t.disposed&(1<<(t.generation-1)))||t.phase==="dead","disposed generation resurrected");
   for(let j=0;j<2;j++){
     must(Boolean(t.owners&(2<<j))===(t.tickets[j]===2),"ticket/owner mismatch");
     if(t.tickets[j]===2)must(t.held[j]===1&&t.generation===1,"stale weak identity upgraded");
   }
   if(op==="upgrade"){
     const allowed=s.phase==="live"&&s.owners!==0&&s.generation===1;
     must(t.tickets[i]===(allowed?2:3),"upgrade result mismatch");
     if(!allowed)must(t.owners===s.owners&&t.phase===s.phase,"failed upgrade changed ownership");
   }
   if(op==="dispose")must(s.phase==="dying"&&!s.owners,"disposal before last release");
   if(op==="reuse")must(s.phase==="dead"&&s.generation===1&&t.generation===2,"unsafe slot reuse");
 }
 function explore(mutant){
   const q=[initial],seen=new Set([key(initial)]);let transitions=0,upgraded=0,denied=0,retirements=0,reuses=0;
   for(let k=0;k<q.length;k++)for(const e of edges(q[k],mutant)){
     check(q[k],e);transitions++;
     if(e.op==="upgrade"){if(e.t.tickets[e.i]===2)upgraded++;else denied++;}
     if(e.op==="dispose")retirements++;
     if(e.op==="reuse")reuses++;
     const id=key(e.t);if(!seen.has(id)){seen.add(id);q.push(e.t);}
   }
   must(upgraded&&denied&&retirements&&reuses,"insufficient coverage");
   return {states:seen.size,transitions,upgraded,denied,retirements,reuses};
 }
 const baseline=explore();
 const mutants={"ignore-generation":"stale weak identity upgraded",resurrect:"liveness/ownership mismatch","early-dispose":"liveness/ownership mismatch"};
 const detected={};
 for(const [m,expected] of Object.entries(mutants)){
   let why;try{explore(m)}catch(e){why=e.message;}
   must(why===expected,"mutation not detected as expected: "+m+" "+why);
   detected[m]=why;
 }
 return {...baseline,detected};
}
console.log(JSON.stringify(verifyWeakUpgrade()));
