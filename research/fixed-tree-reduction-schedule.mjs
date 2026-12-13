// Fixed-tree reduction symbolic DAG model, not numeric codegen or scheduler refinement.
// Explore all reachable completion masks for lengths 0..16. Ordered expressions
// treat add as a pure deterministic binary operation; no associativity assumed.
function verify(){
  // Symbolic ordered addition: no associativity, commutativity or IEEE algebra
  // assumed. Internal operations run once, only after both children are ready.
  function reference(lo,hi){
    const n=hi-lo;
    if(n===0)return "zero";
    if(n===1)return `x${lo}`;
    let cut=1;while(2*cut<n)cut*=2;
    return `(${reference(lo,lo+cut)}+${reference(lo+cut,hi)})`;
  }
  function plan(n,mutant){
    const nodes=[];
    let level=Array.from({length:n},(_,i)=>({expr:`x${i}`,bit:0}));
    if(!n)return {nodes,root:{expr:"zero",bit:0}};
    while(level.length>1){
      const next=[];
      for(let i=0;i+1<level.length;i+=2){
        const a=level[i],b=level[i+1],bit=1<<nodes.length;
        const expr=mutant==="swap"&&nodes.length===0?`(${b.expr}+${a.expr})`:`(${a.expr}+${b.expr})`;
        const node={bit,deps:a.bit|b.bit,expr};
        nodes.push(node);next.push(node);
      }
      if(level.length%2&&mutant!=="drop_odd")next.push(level.at(-1));
      level=next;
    }
    return {nodes,root:level[0]};
  }
  function explore(n,mutant){
    const {nodes,root}=plan(n,mutant);
    if(root.expr!==reference(0,n))return {bad:"ordered expression mismatch",n};
    if(nodes.length!==Math.max(0,n-1))return {bad:"operation count mismatch",n};
    const all=(1<<nodes.length)-1, seen=new Set([0]),queue=[0];
    let edges=0,terminals=0;
    for(let j=0;j<queue.length;j++){
      const mask=queue[j];
      if((root.bit===0||(mask&root.bit)!==0)||mutant==="early_publish"){
        if(mask!==all)return {bad:"published before all operations completed",n,mask};
        terminals++;
      }
      for(const node of nodes){
        const ready=(mask&node.deps)===node.deps;
        const done=(mask&node.bit)!==0;
        if((done&&mutant!=="duplicate")||(!ready&&mutant!=="early_dependency"))continue;
        if(done)return {bad:"operation executed twice",n,mask};
        if(!ready)return {bad:"operation executed before inputs ready",n,mask};
        edges++;
        const next=mask|node.bit;
        if(!seen.has(next)){seen.add(next);queue.push(next);}
      }
    }
    if(terminals!==1)return {bad:"missing unique terminal state",n};
    return {states:seen.size,edges,terminals};
  }
  let states=0,edges=0,terminals=0;
  for(let n=0;n<=16;n++){
    const r=explore(n);
    if(r.bad)throw Error(JSON.stringify(r));
    states+=r.states;edges+=r.edges;terminals+=r.terminals;
  }
  const mutants={};
  for(const m of ["swap","drop_odd","early_publish","duplicate","early_dependency"]){
    for(let n=0;n<=16;n++){const r=explore(n,m);if(r.bad){mutants[m]=r;break;}}
    if(!mutants[m])throw Error("undetected mutant "+m);
  }
  return {baseline:{lengths:17,states,edges,terminals},mutants};
}
console.log(JSON.stringify(verify(),null,2));
