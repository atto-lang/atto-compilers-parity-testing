// Research draft: Validate checked scalar fold against an exhaustive small-width oracle
// Alive2-inspired bounded translation validation; complements existing i64 SMT files. Observable failure and order matter.
// Scope: host-only finite oracle. NOT guest/compiler/runtime evidence or a general proof.
// Run: node formal/research-checked-fold-validation-v1.mjs
(function suite(){
 const check=(v,m)=>{if(!v)throw Error(m)}; const lo=-8,hi=7;
 const add=(a,b)=>a+b<lo||a+b>hi?null:a+b;
 const eval3=(a,b,c)=>{const r=add(a,b);return r===null?null:add(r,c)};
 const reassoc=(a,b,c)=>{const r=add(b,c);return r===null?null:add(a,r)};
 let unsafe=0,safe=0;
 for(let a=lo;a<=hi;a++)for(let b=lo;b<=hi;b++)for(let c=lo;c<=hi;c++){
   const ref=eval3(a,b,c),candidate=reassoc(a,b,c);
   if(ref!==candidate)unsafe++;
   if(add(a,b)!==null&&add(b,c)!==null){check(ref===candidate,"guarded equivalence");safe++;}
 }
 check(unsafe>0&&safe>0,"mutation and guard witnesses");check(eval3(7,1,-1)===null&&reassoc(7,1,-1)===7,"overflow counterexample");
})();
console.log("host model assertions passed");
