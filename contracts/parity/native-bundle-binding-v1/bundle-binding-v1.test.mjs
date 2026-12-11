import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {encodeBinding, verifyBinding} from './bundle-binding-v1.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const payload=(label,n)=>Buffer.from(`${label}:${n}:é\0`, 'utf8');
test('4096 ordered object/map bindings, mutations and trusted digest checks',()=>{
  const stream=createHash('sha256');const seen=new Set();
  for(let i=0;i<64;i++)for(let j=0;j<64;j++){
    const a=payload('object',i),b=payload('map',j),m=encodeBinding(a,b),d=sha(m);
    assert.equal(m.length,184); assert.equal(verifyBinding(m,a,b,d),true);
    assert.equal(verifyBinding(m,b,a,d),false);
    assert.equal(verifyBinding(m,payload('object',i+64),b,d),false);
    assert.equal(verifyBinding(m,a,payload('map',j+64),d),false);
    assert.equal(verifyBinding(m,a,b,'0'.repeat(64)),false);
    const changed=encodeBinding(b,a);assert.equal(verifyBinding(changed,b,a,d),false);
    assert.ok(!seen.has(d));seen.add(d);stream.update(m);
  }
  console.log('bindings=4096; rejected mutations=20480; aggregate='+stream.digest('hex'));
});
test('exact wire form, noncanonical metadata and empty buffers reject',()=>{
  const a=Buffer.from('a'),b=Buffer.from('b'),m=encodeBinding(a,b),d=sha(m);
  for(const altered of [Buffer.concat([m,Buffer.from('\n')]),m.subarray(0,-1),Buffer.from(m.toString().toUpperCase()),Buffer.from(m.toString().replaceAll('\n','\r\n')),Buffer.from(m.toString().replace('object-sha256','source-map-sha256'))]){
    assert.equal(verifyBinding(altered,a,b,sha(altered)),false);
  }
  for(const bad of [d.toUpperCase(),d+'\n',d.slice(1),null]) assert.equal(verifyBinding(m,a,b,bad),false);
  assert.throws(()=>encodeBinding(Buffer.alloc(0),b));assert.throws(()=>encodeBinding(a,Buffer.alloc(0)));
});
