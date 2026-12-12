// Research only: companion to atto-spec #689 and #274.
// Atomic, serialized commit assumed; no actual runtime memory-order or compiler proof.
// Two prevalidated proposals may be incompatible together. Revalidate under the
// publication lock, or compare the exact non-reused snapshot version at commit.
// This model uses the latter; stale proposals are rejected without mutation.
function concurrentEdgePublication() {
  // Four vertices, two single-use writers, no vertex reuse or version wrap.
  // A commit is an atomic compare-version-and-publish operation.
  const N=4, limit=1<<(N*N);
  const dag=new Uint8Array(limit);
  for(let g=0;g<limit;g++){
    let left=15;
    while(left){
      let zero=0;
      for(let v=0;v<N;v++)if(left&(1<<v)){
        let incoming=false;
        for(let u=0;u<N;u++)if((left&(1<<u))&&(g&(1<<(N*u+v))))incoming=true;
        if(!incoming)zero|=1<<v;
      }
      if(!zero)break;
      left &= ~zero;
    }
    dag[g]=Number(left===0);
  }
  function reach(g,from,to){
    let seen=0,front=1<<from;
    while(front){
      if(front&(1<<to))return true;
      seen|=front;
      let next=0;
      for(let u=0;u<N;u++)if(front&(1<<u))next|=(g>>(N*u))&15;
      front=next&~seen;
    }
    return false;
  }
  const schedules=[[0,1,2,3],[0,2,1,3],[0,2,3,1],[2,3,0,1],[2,0,3,1],[2,0,1,3]];
  let dags=0,cases=0,staleRejections=0,published=0,unfencedViolations=0;
  function check(x,m){if(!x)throw Error(m);}
  for(let initial=0;initial<limit;initial++){
    if(!dag[initial])continue;
    dags++;
    for(let a=0;a<16;a++)for(let b=0;b<16;b++)for(const order of schedules){
      cases++;
      for(const mutant of [false,true]){
        let g=initial,epoch=0;
        const proposals=[a,b],snap=[-1,-1],ok=[false,false];
        let bad=false;
        for(const op of order){
          const i=op>>1, e=proposals[i],mask=1<<e;
          if(!(op&1)){
            snap[i]=epoch;
            ok[i]=!reach(g,e%N,Math.floor(e/N));
            check(ok[i]===Boolean(dag[g|mask]),"validation differs from independent DAG oracle");
          } else {
            const before=g, oldEpoch=epoch;
            const valid=ok[i]&&(mutant||snap[i]===epoch);
            if(valid){g|=mask;epoch++;}
            if(!mutant){
              if(ok[i]&&snap[i]!==oldEpoch)staleRejections++;
              if(valid)published++;
              check(dag[g]===1,"fenced publication introduced cycle");
              check(valid ? (epoch===oldEpoch+1&&g===(before|mask)) : (epoch===oldEpoch&&g===before),"publication atomicity");
            } else if(!dag[g])bad=true;
          }
          if(bad)break;
        }
        if(mutant&&bad)unfencedViolations++;
      }
    }
  }
  check(dags===543&&cases===834048&&unfencedViolations>0,"coverage or mutation control failure");
  return {dags,cases,published,staleRejections,unfencedViolations};
}
console.log(JSON.stringify(concurrentEdgePublication()));
