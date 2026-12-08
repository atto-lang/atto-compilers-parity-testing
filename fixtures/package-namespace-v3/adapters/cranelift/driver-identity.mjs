// Host-only cache identity. The driver and its dependencies must be trusted
// and immutable while running; this is not an execution sandbox or attestation.
import {createHash} from 'node:crypto';
import {accessSync,closeSync,constants,fstatSync,openSync,readSync,realpathSync} from 'node:fs';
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
