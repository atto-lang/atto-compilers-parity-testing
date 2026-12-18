// Reference model, not compiler refinement. For all admitted identities, splitting at the four fixed separators recovers each hex field; two hex digits recover one byte, and the fixed ABI suffix recovers arity. Thus decode(encode(x))=x implies injectivity. Enumeration is a regression control, not the unbounded proof.
function verifyQualifiedSymbol(){
  const names=["a","b","ab","a_b","a0","_a"];
  const versions=["1","10","1.0","1.0.0","2.0.0","1.0+build","1-rc"];
  const hex=s=>Array.from(s,c=>c.charCodeAt(0).toString(16).padStart(2,"0")).join("");
  const encode=(fields,arity)=>"atto_pkg_v1_"+fields.map(hex).join("_")+"_i64a"+arity;
  const decode=s=>{
    const match=/^atto_pkg_v1_([0-9a-f]+)_([0-9a-f]+)_([0-9a-f]+)_([0-9a-f]+)_i64a([0-4])$/.exec(s);
    if(!match)return null;
    const fields=match.slice(1,5).map(x=>x.length%2?null:x.match(/../g).map(b=>String.fromCharCode(parseInt(b,16))).join(""));
    if(fields.some(x=>x===null)||![fields[0],fields[2],fields[3]].every(x=>/^[A-Za-z_][A-Za-z_0-9]{0,127}$/.test(x))||! /^[A-Za-z0-9.+-]{1,64}$/.test(fields[1])||fields[3]==="main")return null;
    return {fields,arity:Number(match[5])};
  };
  const seen=new Set(),mutants=Array.from({length:5},()=>new Map());let roundtrips=0;
  const omissions=[0,0,0,0,0];
  for(const p of names)for(const v of versions)for(const n of names)for(const s of names)for(let a=0;a<5;a++){
    const fields=[p,v,n,s],id=encode(fields,a),decoded=decode(id);
    if(seen.has(id)||JSON.stringify(decoded)!==JSON.stringify({fields,arity:a}))throw Error("roundtrip or collision");
    seen.add(id);roundtrips++;
    const all=[...fields,a];
    for(let i=0;i<5;i++){
      const key=JSON.stringify(all.filter((_,j)=>j!==i));
      if(mutants[i].has(key))omissions[i]++;
      else mutants[i].set(key,id);
    }
  }
  for(const bad of ["atto_pkg_v1_61_31_61_6_i64a0","atto_pkg_v1_61_31_61_61_i64a5","atto_pkg_v1_61_31_61_6d61696e_i64a0","atto_pkg_v1_61_5f_61_61_i64a0","atto_pkg_v1_61_31_61_61_i64a0_extra"]){if(decode(bad)!==null)throw Error("accepted malformed encoding")}
  if(omissions.some(x=>!x))throw Error("mutation not detected");
  // Without field framing, a|bc and ab|c concatenate to identical bytes.
  if(hex("a")+hex("bc")!==hex("ab")+hex("c"))throw Error("framing mutation witness absent");
  return {roundtrips,distinct:seen.size,omissions,malformedRejected:5,framingWitness:true};
}
console.log(JSON.stringify(verifyQualifiedSymbol()));
