// Bounded reference for atto-spec #253 and parity #53/#58.
// Run: node tests/link-mode-publication-model.test.mjs
// Model only: binary representatives per field, no hybrid or real artifact/loader refinement.
function verifyLinkPublication() {
  // Abstract finite model, not a compiler, cache implementation, or OS loader.
  // Every field is independently variable and encoded positionally.
  const fields = ["linkMode", "packageInstance", "namespace", "publicAbi",
    "target", "toolchain", "runtimeProfile", "sourceDigest"];
  const size = 1 << fields.length;
  const facts = Array.from({length:size}, (_, i) =>
    fields.map((_, bit) => (i >> bit) & 1));
  const key = (f, omit = -1) => JSON.stringify(f.filter((_, i) => i !== omit));
  const keys = facts.map(f => key(f));
  const weakened = fields.map((_, i) => facts.map(f => key(f,i)));
  const omissionWitnesses = Object.fromEntries(fields.map(n => [n,0]));
  let keyPairs=0;
  for(let a=0;a<size;a++) for(let b=0;b<size;b++){
    const same = a === b; // independent bit-inventory oracle
    if((keys[a]===keys[b])!==same) throw Error("identity mismatch");
    for(let i=0;i<fields.length;i++)
      if(!same && weakened[i][a]===weakened[i][b]) omissionWitnesses[fields[i]]++;
    keyPairs++;
  }
  if(Object.values(omissionWitnesses).some(n=>n===0)) throw Error("undetected field omission");
  const gates=["snapshot","epoch","compile","link","validation","closure"];
  const gateWitnesses=Object.fromEntries(gates.map(n=>[n,0]));
  function publish(state, candidate, omit="") {
    const admitted = (omit==="snapshot" || keys[state.snapshot]===keys[candidate.snapshot])
      && (omit==="epoch" || state.epoch===candidate.epoch)
      && (omit==="compile" || candidate.compiled)
      && (omit==="link" || candidate.linked)
      && (omit==="validation" || candidate.validated)
      && (omit==="closure" || candidate.closure);
    if(!admitted) return state;
    return {...state, epoch:state.epoch+1, active:candidate.snapshot};
  }
  let cases=0, accepted=0, rejected=0;
  // Full metadata pairs, four combinations of observed/current epoch, sixteen
  // admission masks. A rejected attempt must preserve the identical state.
  for(let current=0;current<size;current++) for(let requested=0;requested<size;requested++)
    for(let epoch=0;epoch<2;epoch++) for(let captured=0;captured<2;captured++)
      for(let mask=0;mask<16;mask++){
        const state={snapshot:current,epoch,active:current^1};
        const c={snapshot:requested,epoch:captured,compiled:!!(mask&1),
          linked:!!(mask&2),validated:!!(mask&4),closure:!!(mask&8)};
        const expected=current===requested && epoch===captured && mask===15;
        const next=publish(state,c);
        if(expected){
          if(next===state||next.active!==current||next.epoch!==epoch+1)throw Error("bad commit");
          accepted++;
        }else{
          if(next!==state||next.active!==(current^1)||next.epoch!==epoch)throw Error("bad rollback");
          rejected++;
          // Count one-fault witnesses directly, not by rerunning every mutant
          // over all 4M cases. Confirm the mutant actually admits the witness.
          const failed=[current!==requested,epoch!==captured,!(mask&1),
            !(mask&2),!(mask&4),!(mask&8)];
          if(failed.filter(Boolean).length===1){
            const gate=gates[failed.indexOf(true)];
            if(publish(state,c,gate)===state)throw Error("undetected gate omission");
            gateWitnesses[gate]++;
          }
        }
        cases++;
      }
  if(Object.values(gateWitnesses).some(n=>n===0))throw Error("missing gate witness");
  // Two workers stage against the same epoch. Test both orderings, all
  // source/link-mode changes, and all validator outcomes. Only the first
  // valid publication for that epoch may change the committed generation.
  let histories=0, secondRejected=0;
  for(let old=0;old<size;old++)for(let next=0;next<size;next++)
    for(let mask=0;mask<4;mask++)for(let order=0;order<2;order++){
      let s={snapshot:next,epoch:0,active:old};
      const candidates=[{snapshot:old,epoch:0,compiled:true,linked:true,validated:!!(mask&1),closure:true},
        {snapshot:next,epoch:0,compiled:true,linked:true,validated:!!(mask&2),closure:true}];
      let successes=0;
      for(const i of order?[1,0]:[0,1]){
        const before=s;
        const expected=successes===0&&candidates[i].snapshot===next&&candidates[i].validated;
        s=publish(s,candidates[i]);
        if((s!==before)!==expected)throw Error("bad interleaving");
        if(expected) successes++;
        else if(successes)secondRejected++;
      }
      if(successes>1||s.epoch!==successes||s.active!==(successes?next:old))throw Error("bad history");
      histories++;
    }
  return {keyPairs,cases,accepted,rejected,histories,secondRejected,omissionWitnesses,gateWitnesses};
}
console.log(JSON.stringify(verifyLinkPublication()));
