import test from 'node:test';
import assert from 'node:assert/strict';
import {chmodSync,mkdtempSync,rmSync,symlinkSync,truncateSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {driverIdentity,sameDriver} from './driver-identity.mjs';
test('same-path replacement changes compiler cache identity; byte restore recovers it',()=>{
 const root=mkdtempSync(join(tmpdir(),'atto-driver-id-'));
 try{
  const p=join(root,'driver'),alias=join(root,'alias'),other=join(root,'other');
  const one='#!/bin/sh\nexit 0\n',two='#!/bin/sh\nexit 1\n';
  writeFileSync(p,one,{mode:0o700});symlinkSync(p,alias);
  const original=driverIdentity(p);
  assert.equal(sameDriver(original,driverIdentity(alias)),true);
  writeFileSync(p,two);assert.equal(sameDriver(original,driverIdentity(p)),false);
  writeFileSync(p,one);assert.equal(sameDriver(original,driverIdentity(p)),true);
  writeFileSync(other,one,{mode:0o700});assert.equal(sameDriver(original,driverIdentity(other)),false);
  chmodSync(p,0o600);assert.throws(()=>driverIdentity(p));
 }finally{rmSync(root,{recursive:true,force:true})}
});
test('missing, empty, nonregular and oversize drivers fail closed',()=>{
 const root=mkdtempSync(join(tmpdir(),'atto-driver-invalid-'));
 try{
  const p=join(root,'driver');
  assert.throws(()=>driverIdentity(''));
  assert.throws(()=>driverIdentity(p));
  assert.throws(()=>driverIdentity(root));
  writeFileSync(p,'',{mode:0o700});assert.throws(()=>driverIdentity(p));
  truncateSync(p,256*1024*1024+1);assert.throws(()=>driverIdentity(p));
 }finally{rmSync(root,{recursive:true,force:true})}
});
