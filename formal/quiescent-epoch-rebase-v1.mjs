// MODEL_ONLY, companion to #118. Three cycle edges, three epoch values, two tickets.
// Reset is atomic with admission and requires no outstanding validation tickets.
// Induction within an epoch interval: equality implies no intervening mutation;
// a reset cannot bridge a live ticket across intervals. No lock-free, memory-order,
// runtime liveness, or compiler proof. Reset may be starved by undrained tickets.
function verifyQuiescentEpochReset(){
  const max=2, init={g:0,e:0,t:[-1,-1]};
  const key=s=>[s.g,s.e,...s.t].join(",");
  const assert=(v,m)=>{if(!v)throw Error(m)};
  function run(allowPendingReset){
    const queue=[{s:init,path:[]}],seen=new Set([key(init)]);
    let transitions=0,reset=0,blocked=0,stale=0,commits=0;
    for(let k=0;k<queue.length;k++){
      const {s,path}=queue[k];
      const copy=()=>({g:s.g,e:s.e,t:s.t.slice()});
      const add=(n,t)=>{
        transitions++;
        if(t.g===7)return [...path,n];
        assert(t.e>=0&&t.e<=max,"epoch range");
        const id=key(t);if(!seen.has(id)){seen.add(id);queue.push({s:t,path:[...path,n]});}
      };
      for(let i=0;i<2;i++){
        if(s.t[i]===-1){
          for(let e=0;e<3;e++)if(!(s.g&(1<<e))&&(s.g|(1<<e))!==7){
            const t=copy();t.t[i]=s.e*3+e;const x=add(`validate ${i} ${e} @${s.e}`,t);if(x)return {witness:x};
          }
        }else{
          const t=copy();t.t[i]=-1;let x=add(`discard ${i}`,t);if(x)return {witness:x};
          const c=copy();c.t[i]=-1;
          if(Math.floor(s.t[i]/3)!==s.e)stale++;
          else if(s.e<max){c.g|=1<<(s.t[i]%3);c.e++;commits++;}
          x=add(`commit ${i} @${s.e}`,c);if(x)return {witness:x};
        }
      }
      for(let e=0;e<3;e++)if((s.g&(1<<e))&&s.e<max){
        const t=copy();t.g&=~(1<<e);t.e++;const x=add(`delete ${e} @${s.e}`,t);if(x)return {witness:x};
      }
      if(s.e===max){
        if(s.t.every(v=>v===-1)||allowPendingReset){
          const t=copy();t.e=0;reset++;const x=add("reset",t);if(x)return {witness:x};
        }else blocked++;
      }
    }
    return {states:seen.size,transitions,reset,blocked,stale,commits};
  }
  const baseline=run(false),mutant=run(true);
  assert(!baseline.witness&&baseline.reset>0&&baseline.blocked>0&&baseline.stale>0,"baseline coverage");
  assert(mutant.witness&&mutant.witness.includes("reset"),"mutant control not detected");
  return {baseline,mutant};
}
console.log(JSON.stringify(verifyQuiescentEpochReset()));
