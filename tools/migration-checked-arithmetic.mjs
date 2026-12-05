// Candidate portable differential fixtures; not normative or guest-certified.
export function arithmetic_vectors() {
  const min = -(1n << 63n), max = (1n << 63n) - 1n;
  const values = [min,min+1n,-(1n<<32n),-2n,-1n,0n,1n,2n,1n<<32n,max-1n,max];
  const literal = x => x === min ? '(-9223372036854775807 - 1)' : x < 0n ? '('+x+')' : String(x);
  const vectors = [];
  for (const op of ['add','sub','mul','neg']) {
    for (const [i,a] of values.entries()) {
      for (const [j,b] of (op === 'neg' ? [0n] : values).entries()) {
        const n = op==='add' ? a+b : op==='sub' ? a-b : op==='mul' ? a*b : -a;
        const ok = n>=min && n<=max;
        const expression = op==='neg' ? '-a' : 'a '+({add:'+',sub:'-',mul:'*'}[op])+' b';
        const args = op==='neg' ? literal(a) : literal(a)+', '+literal(b);
        const parameters = op==='neg' ? 'int a' : 'int a, int b';
        const body = ok ? 'if calculate('+args+') eq '+literal(n)+' then return 42; fi return 1;' : 'return calculate('+args+');';
        vectors.push({id:op+'_'+i+'_'+j,profile:'checked-i64-v1',operator:op,operands:op==='neg'?[String(a)]:[String(a),String(b)],
          expected:ok?{kind:'return',value:String(n),guest_exit:42}:{kind:'overflow',code:'integer_overflow',guest_exit:null},
          source:'// oreslang:checked-i64-v1\nfnc calculate('+parameters+'): int { return '+expression+'; }\npub fnc main(): int { '+body+' }\n'});
      }
    }
  }
  return vectors;
}
