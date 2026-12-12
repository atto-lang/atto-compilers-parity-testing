// MODEL_ONLY: extends #115's non-reused version assumption.
// Induction: successful mutation advances a non-reused epoch, so equality
// implies no intervening graph mutation since validation. At exhaustion all
// mutation is denied; pending tickets may be discarded. Not an ABI choice,
// lock-free implementation, compiler proof, or production liveness guarantee.
function verifyEpochExhaustion(){
  // Three fixed vertices with candidate edges A->B, B->C, C->A.
  // Exactly two outstanding validations; graph commits and deletes are atomic.
  // Four version values, no reuse in the safe design; exhaustion seals mutation.
  const MAX=3;
  const valid=g=>g!==7;
  const key=s=>[s.g,s.v,...s.t].join(",");
  const start={g:0,v:0,t:[-1,-1]};
  const assert=(x,m)=>{if(!x)throw Error(m)};
  function explore(mutant){
    const q=[{s:start,path:[]}],seen=new Set([key(start)]);
    let transitions=0,commits=0,stale=0,exhausted=0;
    function bump(v){return mutant==="wrap"?(v+1)%4:v+1;}
    for(let pos=0;pos<q.length;pos++){
      const {s,path}=q[pos];
      function add(op,t){
        transitions++;
        if(!valid(t.g))return {witness:[...path,op],graph:t.g};
        assert(t.v>=0&&t.v<=MAX,"out-of-range version");
        const k=key(t);if(!seen.has(k)){seen.add(k);q.push({s:t,path:[...path,op]});}
      }
      function next(){return {g:s.g,v:s.v,t:s.t.slice()};}
      for(let i=0;i<2;i++){
        if(s.t[i]<0){
          for(let e=0;e<3;e++){
            if((s.g&(1<<e))||!valid(s.g|(1<<e)))continue;
            const t=next();t.t[i]=s.v*3+e;
            const bad=add(`validate(${i},${e},v${s.v})`,t);if(bad)return bad;
          }
        }else{
          const drop=next();drop.t[i]=-1;let bad=add(`discard(${i})`,drop);if(bad)return bad;
          const version=Math.floor(s.t[i]/3),edge=s.t[i]%3;
          const t=next();t.t[i]=-1;
          if(version!==s.v)stale++;
          else if(s.v===MAX&&mutant!=="wrap")exhausted++;
          else{
            t.g|=1<<edge;
            t.v=mutant==="no-bump"?s.v:bump(s.v);
            commits++;
          }
          bad=add(`commit(${i},${edge},v${s.v})`,t);if(bad)return bad;
        }
      }
      for(let e=0;e<3;e++)if(s.g&(1<<e)){
        if(s.v===MAX&&mutant!=="wrap"){exhausted++;continue;}
        const t=next();t.g&=~(1<<e);t.v=bump(s.v);
        const bad=add(`delete(${e},v${s.v})`,t);if(bad)return bad;
      }
    }
    return {states:seen.size,transitions,commits,stale,exhausted};
  }
  const baseline=explore();
  assert(baseline.states&&baseline.commits&&baseline.stale&&baseline.exhausted,"missing baseline coverage");
  const wrap=explore("wrap"),noBump=explore("no-bump");
  assert(wrap.graph===7&&noBump.graph===7,"mutation not detected");
  return {baseline,wrap,noBump};
}
console.log(JSON.stringify(verifyEpochExhaustion()));
