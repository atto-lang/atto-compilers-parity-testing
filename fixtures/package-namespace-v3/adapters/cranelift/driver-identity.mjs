// Host-only cache identity. The driver and its dependencies must be trusted
// and immutable while running; this is not an execution sandbox or attestation.
import {createHash} from 'node:crypto';
import {accessSync,closeSync,constants,fstatSync,openSync,readSync,realpathSync} from 'node:fs';
import {isAbsolute} from 'node:path';
const MAX_DRIVER_BYTES=256n*1024n*1024n;
const identity=s=>[s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].join(':');
export function driverIdentity(path){
 if(typeof path!=='string'||path.length===0)throw Error('E_DRIVER_IDENTITY: explicit driver path required');
 const resolved=realpathSync(path);
 accessSync(resolved,constants.X_OK);
 const fd=openSync(resolved,constants.O_RDONLY|constants.O_NONBLOCK);
 try{
  const before=fstatSync(fd,{bigint:true});
  if(!before.isFile()||before.size===0n||before.size>MAX_DRIVER_BYTES)throw Error('E_DRIVER_IDENTITY: invalid driver file');
  const hash=createHash('sha256'),buf=Buffer.allocUnsafe(64*1024);
  let remaining=Number(before.size);
  while(remaining>0){
   const n=readSync(fd,buf,0,Math.min(remaining,buf.length),null);
   if(n===0)throw Error('E_DRIVER_IDENTITY: driver changed while hashing');
   hash.update(buf.subarray(0,n));remaining-=n;
  }
  if(readSync(fd,buf,0,1,null)!==0||identity(before)!==identity(fstatSync(fd,{bigint:true})))throw Error('E_DRIVER_IDENTITY: driver changed while hashing');
  return {path:resolved,digest:hash.digest('hex')};
 }finally{closeSync(fd)}
}
export function sameDriver(a,b){return a.path===b.path&&a.digest===b.digest;}

// Cache scope: direct tool binaries, invocation paths, fixed child environment,
// and working directory. Trusted immutable transitive tools/libraries and cwd
// contents remain a caller obligation. No sandbox or hostile ABA protection.
function invoked(path){
 if(typeof path!=='string'||!isAbsolute(path))throw Error('E_TOOLCHAIN_IDENTITY: absolute executable path required');
 return {...driverIdentity(path),invocation:path};
}
function sameInvocation(a,b){return a.invocation===b.invocation&&sameDriver(a,b);}
export function childEnvironment(searchPath){
 // Never inherit compiler flags, loader overrides, credentials or arbitrary
 // configuration from process.env. This deliberately supports a sealed host fixture.
 return {PATH:searchPath,LANG:'C',LC_ALL:'C',TZ:'UTC',SOURCE_DATE_EPOCH:'0'};
}
export function toolchainIdentity(driverPath,searchPath,cwd=process.cwd()){
 if(!isAbsolute(cwd))throw Error('E_TOOLCHAIN_IDENTITY: absolute working directory required');
 if(typeof searchPath!=='string'||searchPath.length===0)throw Error('E_TOOLCHAIN_IDENTITY: explicit PATH required');
 const dirs=searchPath.split(':');
 if(dirs.some(d=>!isAbsolute(d)))throw Error('E_TOOLCHAIN_IDENTITY: absolute PATH entries required');
 const tools={};
 for(const name of ['cc','objcopy','readelf']){
  for(const dir of dirs){
   const candidate=dir+'/'+name;
   try{accessSync(candidate,constants.X_OK)}catch(e){
    if(['ENOENT','ENOTDIR','EACCES'].includes(e.code))continue;
    throw e;
   }
   // Do not silently fall back if the selected path fails identity admission.
   tools[name]=invoked(candidate);break;
  }
  if(!tools[name])throw Error('E_TOOLCHAIN_IDENTITY: missing '+name);
 }
 return {driver:invoked(driverPath),searchPath,cwd,env:childEnvironment(searchPath),tools};
}
export function sameToolchain(a,b){
 return a.searchPath===b.searchPath&&a.cwd===b.cwd&&JSON.stringify(a.env)===JSON.stringify(b.env)&&sameInvocation(a.driver,b.driver)&&['cc','objcopy','readelf'].every(n=>sameInvocation(a.tools[n],b.tools[n]));
}
