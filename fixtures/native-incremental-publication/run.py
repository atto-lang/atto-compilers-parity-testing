#!/usr/bin/env python3
"""Temporary test-only adapters, no production source modifications retained.
Run against a clean exact public checkout of the selected compiler.
"""
import hashlib
import itertools
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

backend, root, expected_head, *selection = sys.argv[1:]
case = selection[0] if selection else "scalar"
if len(selection) > 1 or case not in ("scalar", "named", "boolean"):
    raise SystemExit("unknown fixture")
filename = "fixture.json" if case == "scalar" else f"fixture-{case}.json"
fixture = json.loads(Path(__file__).with_name(filename).read_text())
if fixture["version"] != 1 or (fixture["initial_result"], fixture["edited_result"]) != (42, 43):
    raise SystemExit("unexpected fixture contract")
print("PARITY_CASE", case, flush=True)
root = Path(root).resolve()
def git(*args):
    return subprocess.check_output(["git", "-C", str(root), *args], text=True).strip()
if git("rev-parse", "HEAD") != expected_head or git("status", "--porcelain"):
    raise SystemExit("exact clean checkout required")
print("PARITY_SOURCE", backend, expected_head, git("rev-parse", "HEAD^{tree}"), flush=True)
a = " ".join(fixture["declarations"])
b = " ".join(fixture["edit"])
invalid = fixture["invalid"]
permutations = [" ".join(p) for p in itertools.permutations(fixture["declarations"])]
for label, source in [("initial", a), ("edited", b), ("invalid", invalid)] + [(f"perm{i}", s) for i,s in enumerate(permutations)]:
    print("PARITY_FIXTURE", label, hashlib.sha256(source.encode()).hexdigest(), flush=True)
literal = json.dumps
def run(*args):
    subprocess.run(args, cwd=root, check=True)
if backend == "forge":
    old = (root / "tests/linked_object_session.cpp").read_text()
    prefix, marker, _ = old.partition("int main(){")
    # The first occurrence in a C++ string may be a host guest main.
    # Use the outer line anchor instead.
    prefix, marker, _ = old.partition("\nint main(){")
    if not marker:
        raise SystemExit("missing Forge harness anchor")
    code = f"""
int main(){{
    const std::string a={literal(a)},b={literal(b)},invalid={literal(invalid)};
    LinkedObjectSession s(assemble);
    auto first=s.build_checked(a,[&](const ObjectGeneration& x){{guest(x,42);}});
    require(first.compiled==4&&first.reused==0,"cold");
    for(const std::string& source:std::array<std::string,6>{{{','.join(map(literal,permutations))}}}){{
        auto r=s.build_checked(source,[&](const ObjectGeneration& x){{guest(x,42);}});
        require(r.compiled==0&&r.reused==4&&r.objects==first.objects,"permutation");
    }}
    bool denied=false;
    try{{(void)s.build(invalid);}}catch(const std::runtime_error&){{denied=true;}}
    require(denied,"invalid admitted");
    bool callback=false;denied=false;
    try{{(void)s.build_checked(b,[&](const ObjectGeneration& x){{
        guest(x,43);require(x.compiled==1&&x.reused==3,"edit");
        callback=true;throw std::runtime_error("reject candidate");
    }});}}catch(const std::runtime_error&){{denied=true;}}
    require(callback&&denied,"validator not enforced");
    auto old=s.build(a);require(old.reused==4&&old.objects==first.objects,"rollback");
    auto accepted=s.build_checked(b,[&](const ObjectGeneration& x){{guest(x,43);}});
    require(accepted.compiled==1&&accepted.reused==3,"accepted edit");
    auto hit=s.build_checked(b,[&](const ObjectGeneration& x){{guest(x,43);}});
    require(hit.compiled==0&&hit.reused==4&&hit.objects==accepted.objects,"warm");
    auto cold=s.build(b,true);guest(cold,43);require(cold.objects==accepted.objects,"cold bytes");
    std::cout<<"SHARED_NATIVE_PUBLICATION_PASS permutations=6 rollback=pass guests=42/43\\n";
}}
"""
    with tempfile.TemporaryDirectory() as tmp:
        p = Path(tmp) / "shared.cpp"
        p.write_text(prefix + code)
        exe = str(Path(tmp) / "shared")
        run(os.environ.get("CXX", "g++"), "-std=c++20", "-O2", "-I.", "compiler/call_native.cpp", str(p), "-o", exe)
        run(exe)
elif backend in ("llvm", "cranelift"):
    llvm = backend == "llvm"
    path = root / ("src/incremental_objects.rs" if llvm else "src/linked_aot_objects.rs")
    original = path.read_bytes()
    old = original.decode("utf-8")
    anchor = "mod tests {\n    use super::*;" if llvm else "mod tests{\n    use super::*;"
    if old.count(anchor) != 1:
        raise SystemExit("missing Rust test adapter anchor")
    session = "NativeObjectSession::new(&clang()).unwrap()" if llvm else "LinkedObjectSession::default()"
    n = 4 if llvm else 3
    execute = (lambda x,v: f"assert_eq!(run(&{x}.executable),{v});") if llvm else (lambda x,v: f"run({x},{v},0);")
    equal = "" if llvm else "assert_eq!(cold.objects,accepted.objects);"
    code = f"""
    #[test]
    fn shared_native_publication_parity() {{
        let a={literal(a)};let b={literal(b)};let invalid={literal(invalid)};
        let mut s={session};
        let first=s.build_checked(a,false,|x|{{{execute('x',42)} Ok(())}}).unwrap();
        assert_eq!((first.compiled,first.reused),({n},0));
        for source in [{','.join(map(literal,permutations))}] {{
            let r=s.build_checked(source,false,|x|{{{execute('x',42)} Ok(())}}).unwrap();
            assert_eq!((r.compiled,r.reused),(0,{n}));
        }}
        assert!(s.build(invalid,false).is_err());
        let mut called=false;
        let result=s.build_checked(b,false,|x|{{
            {execute('x',43)}
            assert_eq!((x.compiled,x.reused),(1,{n-1}));
            called=true;Err("reject candidate".into())
        }});
        assert!(called&&result.is_err());
        let old=s.build_checked(a,false,|x|{{{execute('x',42)} Ok(())}}).unwrap();
        assert_eq!((old.compiled,old.reused),(0,{n}));
        let accepted=s.build_checked(b,false,|x|{{{execute('x',43)} Ok(())}}).unwrap();
        assert_eq!((accepted.compiled,accepted.reused),(1,{n-1}));
        let hit=s.build_checked(b,false,|x|{{{execute('x',43)} Ok(())}}).unwrap();
        assert_eq!((hit.compiled,hit.reused),(0,{n}));
        let cold=s.build_checked(b,true,|x|{{{execute('x',43)} Ok(())}}).unwrap();
        assert_eq!((cold.compiled,cold.reused),({n},0));
        {equal}
        println!("SHARED_NATIVE_PUBLICATION_PASS permutations=6 rollback=pass guests=42/43");
    }}
"""
    try:
        path.write_text(old.replace(anchor,anchor+code))
        args = ["cargo","test","--locked"] + (["--bin","atto-llvm"] if llvm else ["--lib"])
        with tempfile.TemporaryDirectory(prefix="atto-native-target-") as target:
            env = dict(os.environ, CARGO_TARGET_DIR=target)
            result = subprocess.run(args+["shared_native_publication_parity","--","--nocapture"],cwd=root,env=env,check=True,text=True,stdout=subprocess.PIPE)
        print(result.stdout, end="")
        if "SHARED_NATIVE_PUBLICATION_PASS" not in result.stdout or "1 passed; 0 failed" not in result.stdout:
            raise SystemExit("test did not execute")
    finally:
        path.write_bytes(original)
else:
    raise SystemExit("unknown backend")
if git("status","--porcelain"):
    raise SystemExit("test adapter did not restore clean checkout:\n" + git("status", "--porcelain"))
