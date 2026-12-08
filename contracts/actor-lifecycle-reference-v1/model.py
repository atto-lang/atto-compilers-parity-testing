#!/usr/bin/env python3
"""Synthetic two-pin, two-bit generation model. Not production backend evidence."""
from collections import deque
from pathlib import Path
import hashlib, json, subprocess, tempfile

ROOT = Path(__file__).resolve().parent

def step(state, action):
    p,g,i,l=state; op,t,s=action; b=1<<s
    if op==0 and p==0 and t==g and not (i&b): return 1,(p,g,i|b,l|b)
    if op in (1,5) and p!=2 and t==g and l&b:
        return (2 if op==5 and p==0 else 1),(p,g,i,l&~b)
    if op==2 and p==0 and t==g: return 1,(1,g,i,l)
    if op==3 and p==1 and t==g and l==0: return 1,(2,g,i,l)
    if op==4 and p==2 and t==g and g<3: return 1,(0,g+1,0,0)
    return 0,state

def require(ok,msg):
    if not ok: raise RuntimeError(msg)

def corpus():
    initial=(0,0,0,0); seen={initial}; pending=deque([initial]); rows=[]
    while pending:
        old=pending.popleft(); p,g,i,l=old
        for op in range(6):
            for ticket in range(4):
                for slot in range(2):
                    action=(op,ticket,slot); r,new=step(old,action); q,h,j,m=new
                    require(m&~j==0 and (q!=2 or m==0),'lifetime invariant')
                    require(r!=0 or old==new,'failure atomicity')
                    require(ticket==g or r==0,'stale authority')
                    require(h==g or (p==2 and q==0 and h==g+1),'generation')
                    require(r!=2 or (p==0 and op==5 and l&(1<<slot)),'late publication')
                    require(q!=2 or p==2 or (p==1 and l==0),'early reclaim')
                    require(h!=g or j&i==i,'pin reuse')
                    rows.append((*old,*action,r,q,h,j,m))
                    if new not in seen: seen.add(new); pending.append(new)
    require(len(seen)==88 and len(rows)==4224,'corpus cardinality')
    return rows

def run(args,data=None):
    p=subprocess.run(args,cwd=ROOT,input=data,capture_output=True,timeout=60,check=True)
    require(not p.stderr, f'unexpected stderr: {args[0]}: {p.stderr[:200]!r}')
    return p.stdout

def main():
    rows=corpus(); data=''.join(' '.join(map(str,x[:7]))+'\n' for x in rows).encode()
    expected=[str((r<<8)|(p<<6)|(g<<4)|(i<<2)|l).encode() for _,_,_,_,_,_,_,r,p,g,i,l in rows]
    results={}
    with tempfile.TemporaryDirectory() as tmp:
        td=Path(tmp); gcc=td/'gcc'; clang=td/'clang'; wasm=td/'lifecycle.wasm'
        run(['gcc','-std=c11','-O2','-Wall','-Wextra','-Werror','lifecycle.c','-o',str(gcc)])
        run(['clang','-std=c11','-O2','-Wall','-Wextra','-Werror','-fsanitize=undefined','-fno-sanitize-recover=all','lifecycle.c','-o',str(clang)])
        run(['clang','--target=wasm32','-O2','-nostdlib','-Wl,--no-entry','-Wl,--export=transition','lifecycle.c','-o',str(wasm)])
        run(['javac','-d',str(td),'Lifecycle.java'])
        for name,cmd in [('gcc',[str(gcc)]),('clang-ubsan',[str(clang)]),('java',['java','-cp',str(td),'Lifecycle']),('js',['node','lifecycle.mjs','js']),('wasm',['node','lifecycle.mjs',str(wasm)])]:
            report=[]
            for mode in range(6):
                got=run(cmd+[str(mode)],data).splitlines()
                require(len(got)==len(expected),'output cardinality')
                wrong=sum(a!=b for a,b in zip(got,expected))
                require(wrong==[0,40,288,24,24,8][mode],f'{name}: unexpected mutation result {mode}: {wrong}')
                report.append(wrong)
            results[name]=report
        wasm_sha=hashlib.sha256(wasm.read_bytes()).hexdigest()
    print(json.dumps({'scope':'HOST_REFERENCE_ONLY','states':88,'vectors':len(rows),'input_sha256':hashlib.sha256(data).hexdigest(),'expected_sha256':hashlib.sha256(b'\n'.join(expected)+b'\n').hexdigest(),'wasm_sha256':wasm_sha,'mismatches_by_mode':results},sort_keys=True))

if __name__=='__main__': main()
