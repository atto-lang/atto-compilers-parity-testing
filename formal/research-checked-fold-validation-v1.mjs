// Research draft: Validate checked scalar fold against an exhaustive small-width oracle
// Alive2-inspired bounded translation validation; complements existing i64 SMT files. Observable failure and order matter.
// Scope: host-only finite oracle. NOT guest/compiler/runtime evidence or a general proof.
// Run: node formal/research-checked-fold-validation-v1.mjs
// Wave 2: exhaustive finite model and regression assertions; not guest evidence.
(function suite(){
 const check=(x,m)=>{if(!x)throw Error(m)};
 let cases=0,unsafe=0,guarded=0;
 for(const width of [2,3,4,5,6]){const lo=-(2**(width-1)),hi=2**(width-1)-1;const add=(a,b)=>a+b<lo||a+b>hi?null:a+b;
 // Fault stage is observable in this model; reassociation is only allowed if both intermediate sums are representable.
 const eval3=(a,b,c)=>{const r=add(a,b);if(r===null)return ["fault",1];const s=add(r,c);return s===null?["fault",2]:["value",s];};
 const reassoc=(a,b,c)=>{const r=add(b,c);if(r===null)return ["fault",1];const s=add(a,r);return s===null?["fault",2]:["value",s];};
 for(let a=lo;a<=hi;a++)for(let b=lo;b<=hi;b++)for(let c=lo;c<=hi;c++){const ref=eval3(a,b,c),candidate=reassoc(a,b,c);const equal=ref[0]===candidate[0]&&ref[1]===candidate[1];cases++;if(!equal)unsafe++;
 if(add(a,b)!==null&&add(b,c)!==null){check(equal,"guarded observable equivalence");guarded++;}}
 check(eval3(hi,1,-1)[0]==="fault"&&reassoc(hi,1,-1)[0]==="value","mutation witness");}
 check(cases===299584&&unsafe>0&&guarded>0,"coverage");
 // Native-width boundary witness without JS number truncation.
 const max=(1n<<63n)-1n,min=-(1n<<63n),ok=x=>x>=min&&x<=max;
 check(!ok(max+1n)&&ok(1n-1n)&&ok(max+(1n-1n)),"i64 counterexample");
})();
console.log("host model assertions passed");
