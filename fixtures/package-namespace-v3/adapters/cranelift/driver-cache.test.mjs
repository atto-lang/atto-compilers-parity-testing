// Synthetic C-emitting driver, not actual Cranelift or guest qualification.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {CraneliftV3Adapter} from './native-session.mjs';
const sha=s=>createHash('sha256').update(s).digest('hex');
const header='schema_version = "2"\n[project]\nroot = "."\n';
const pm=header+'[packages.checkout]\nfiles = ["src/unit0.ores"]\n';
const source='namespace billing;\npub fnc function0(): int { return 0; }\n';
const cm=header+'[packages.client]\nfiles = ["src/main.ores"]\n[namespace_dependencies.provider]\nmanifest = "../checkout/.ores.pkg.toml"\npackage = "checkout"\nmanifest_sha256 = "'+sha(pm)+'"\nsources_sha256 = "'+sha('src/unit0.ores\n'+sha(source)+'\n')+'"\n';
const args={consumer:'namespace client;\nimport namespace billing as provider from "checkout";\npub fnc main(): void {\n  stdio.println(provider.function0());\n  return;\n}\n',consumerManifest:cm,providerManifest:pm,sources:new Map([['src/unit0.ores',source]])};
const driver=n=>[
 '#!/bin/sh','set -eu','cat >/dev/null','f=$(mktemp)',"trap 'rm -f \"$f\"' EXIT",
 'printf "%s\\n" \'#include <stdint.h>\' \'int32_t oreslang_scalar_entry(int64_t a,int64_t b,int64_t c,int64_t d,int64_t*out){*out='+n+';return 0;}\' | cc -x c -c - -o "$f"',
 'cat "$f"',''
].join('\n');
test('persistent driver replacement invalidates warm artifacts and failed replacement is atomic',()=>{
 const root=mkdtempSync(join(tmpdir(),'atto-driver-adapter-'));
 const old=process.env.ATTO_CRANELIFT_DRIVER;
 try{
  const p=join(root,'driver'),guest=join(root,'guest');
  const execute=a=>{
   writeFileSync(guest,Buffer.from(a.code,'base64'),{mode:0o700});
   const out=spawnSync(guest,[],{encoding:'utf8',timeout:5000});
   assert.equal(out.status,0,String(out.error??out.stderr));return out.stdout;
  };
  process.env.ATTO_CRANELIFT_DRIVER=p;
  writeFileSync(p,driver(7),{mode:0o700});
  const session=new CraneliftV3Adapter(),first=session.build(args),warm=session.build(args);
  assert.equal(execute(first),'7\n');assert.equal(warm.relinked,0);assert.equal(warm.artifactReused,1);
  writeFileSync(p,driver(9));
  const next=session.build(args);
  assert.notEqual(next.driverSha256,first.driverSha256);assert.equal(next.compiled,1);assert.equal(next.relinked,1);assert.equal(execute(next),'9\n');
  writeFileSync(p,'#!/bin/sh\nexit 7\n');assert.throws(()=>session.build(args),/native compiler\/link:/);
  writeFileSync(p,driver(9));
  const recovered=session.build(args);
  assert.equal(recovered.relinked,0);assert.equal(recovered.code,next.code);assert.equal(execute(recovered),'9\n');
 }finally{
  if(old===undefined)delete process.env.ATTO_CRANELIFT_DRIVER;else process.env.ATTO_CRANELIFT_DRIVER=old;
  rmSync(root,{recursive:true,force:true});
 }
});
