"""Build closed actor startup guests. Use sibling repos or pass --root with short directory names."""

import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
TARGETS = "c llvm forge js cranelift rust net rs".split()
cli = argparse.ArgumentParser()
cli.add_argument("--root", type=Path)
cli.add_argument("--targets", nargs="+", choices=TARGETS + ["java"], default=TARGETS)
cli.add_argument("--case", default="all")
cli.add_argument("--report", type=Path)
cli.add_argument("--source", type=Path, help="run a closed program on one target")
cli.add_argument(
    "--bindings", type=Path, help="link a counter and read signed integers from stdin"
)
opt = cli.parse_args()
if opt.bindings and not opt.source:
    cli.error("--bindings requires --source")
if opt.source and (
    "java" in opt.targets or len(opt.targets) != 1 or opt.report or opt.case != "all"
):
    cli.error("--source requires exactly one target and no test options")


def repo(d):
    if opt.root:
        return (opt.root / d).resolve()
    if d == "wasm":
        return HERE.parent.parent / "atto-runtime.wasm"
    return HERE.parent.parent / ("atto-source." + d)


def run(*args, cwd=None, stdin="", failure=False, env=None):
    p = subprocess.run(
        args,
        cwd=cwd,
        input=stdin,
        text=True,
        capture_output=True,
        timeout=300,
        env={**os.environ, "CARGO_PROFILE_DEV_DEBUG": "0", **(env or {})},
    )
    if (p.returncode == 0) == bool(failure) or (
        failure and (failure not in p.stderr or p.stdout)
    ):
        raise ValueError(str(args) + "\n" + p.stdout[-500:] + p.stderr[-1500:])
    return p.stdout


def build(d, root, tmp):
    if d in ["rust", "cranelift", "rs", "llvm"]:
        what = (
            ["--lib"]
            if d in ["rust", "cranelift"]
            else ["--bin", "attoc" if d == "rs" else "atto-llvm"]
        )
        run("cargo", "build", "--locked", *what, cwd=root)
    if d in ["llvm", "forge"]:
        inc = root / "src/main/cpp" if d == "llvm" else root
        heap = (
            inc
            / ("oreslang/runtime" if d == "llvm" else "runtime/arena")
            / "ActorOwnedI64Heap.c"
        )
        run("clang", "-std=c11", "-I", inc, "-c", heap, "-o", tmp / "heap.o")
        if d == "forge":
            run(
                "clang++",
                "-std=c++20",
                "-I",
                inc,
                "-c",
                root / "runtime/scalar_actor.cpp",
                "-o",
                tmp / "actor.o",
            )


def guest(d, tmp, case, source, replay=False, fail=False):
    root = repo(d)
    front = root / "compiler/actor-init"
    work = tmp / case
    work.mkdir()
    path = work / "program.atto"
    path.write_text(source)
    out = work / (
        {
            "js": "guest.mjs",
            "net": "Program.cs",
            "c": "guest.c",
            "rs": "lowered.atto",
            "llvm": "guest.cpp" if replay else "lowered.atto",
            "forge": "guest.cpp",
        }.get(d, "guest.rs")
    )
    args = ["node", front / "compile.mjs", path, out]
    if replay:
        config = work / "inputs.json"
        config.write_text(opt.bindings.read_text() if opt.bindings else '{"seed":"40"}')
        args.append(config)
    if fail and d in ["rs", "llvm"]:
        run(*args, failure="E_INIT_FAILURE")
        if out.exists():
            raise ValueError("published failed program")
        return
    run(*args)
    binary = work / "guest"
    cmd = [binary]
    inp = "4\n" + "0\n2\n" * 16 if replay else ""
    if opt.bindings:
        nums = [int(line) for line in sys.stdin]
        if any(not -(2**63) <= n < 2**63 for n in nums):
            raise ValueError("invalid signed integer")
        inp = "".join(f"{n}\n" for n in nums)

    def check_exhaustion(*command):
        if replay and not opt.bindings:
            run(*command, stdin="0\n" * 17, failure="E_RESTART_LIMIT")

    if d == "c":
        run(
            "clang",
            "-std=c11",
            "-DATTO_PORTABLE_CHECKED",
            "-I",
            root / "runtime",
            out,
            root / "runtime/atto_rt.c",
            "-o",
            binary,
        )
    elif d == "llvm" and not replay:
        collector = work / "replies.c"
        run("node", front / "collector.mjs", path, collector)
        run(
            root / "target/debug/atto-llvm", out, "-o", work / "guest.ll", "--emit-llvm"
        )
        run(
            "clang",
            "-O2",
            "-I",
            root,
            "-pthread",
            work / "guest.ll",
            collector,
            "-o",
            binary,
        )
    elif d in ["llvm", "forge"]:
        inc = root / "src/main/cpp" if d == "llvm" else root
        run(
            "clang++",
            "-std=c++20",
            "-I",
            inc,
            "-pthread",
            out,
            tmp / "heap.o",
            *([tmp / "actor.o"] if d == "forge" else []),
            "-o",
            binary,
        )
    elif d == "js":
        (work / "start.mjs").write_text("""import {run} from './guest.mjs';
import {readFileSync} from 'node:fs';
const spawn=run(text=>process.stdout.write(text));
if(spawn){
  let child=spawn();
  for(const n of readFileSync(0,'utf8').trim().split(/\\s+/).filter(Boolean)){
    try{console.log(String(child(BigInt(n))));}
    catch(e){if(e.message!=='E_DIV_ZERO')throw e;child=spawn();}
  }
}
""")
        cmd = ["node", work / "start.mjs"]
    elif d in ["cranelift", "rust"]:
        lib = "orescranelift" if d == "cranelift" else "atto_rust"
        target = root / "target/debug"
        search = [target / "deps", *(target / "build").glob("*/*/out")]
        run(
            "rustc",
            "--edition=2021",
            out,
            *["-Ldependency=" + str(p) for p in search],
            "--extern",
            lib + "=" + str(target / ("lib" + lib + ".rlib")),
            "-o",
            binary,
        )
    elif d == "net":
        runtime = root / "runtime/Ores.Net.Runtime/Ores.Net.Runtime.csproj"
        project = work / "ActorInit.csproj"
        from xml.sax.saxutils import quoteattr

        project.write_text(
            '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType>'
            "<TargetFramework>net10.0</TargetFramework><Nullable>enable</Nullable></PropertyGroup>"
            "<ItemGroup><ProjectReference Include="
            + quoteattr(str(runtime))
            + "/></ItemGroup></Project>"
        )
        run("dotnet", "build", project, "-p:NuGetAudit=false", cwd=root)
        cmd = ["dotnet", work / "bin/Debug/net10.0/ActorInit.dll"]
    elif d == "rs":
        artifact = work / "guest.wasm"
        run(
            root / "target/debug/attoc",
            *(["--nonzero-mail-v1"] if replay else []),
            out,
            "-o",
            artifact,
        )
        flags = ["--supervised"] if replay else []
        cmd = ["node", repo("wasm") / "tests/actor-init/run.mjs", artifact, *flags]
        check_exhaustion(*cmd)
        check_exhaustion(
            sys.executable,
            repo("wasmtime") / "tests/actor-init/run.py",
            artifact,
            *flags,
        )
        other = run(
            sys.executable,
            repo("wasmtime") / "tests/actor-init/run.py",
            artifact,
            *flags,
            stdin=inp,
        )
        if run(*cmd, stdin=inp) != other:
            raise ValueError("Wasm hosts disagree")
        return other
    else:
        raise ValueError("unknown backend " + d)
    check_exhaustion(*cmd)
    # Reject unrelated crashes and infrastructure failures.
    diagnostic = "PANIC:unreachable" if d == "c" else "E_INIT_FAILURE"
    return run(*cmd, stdin=inp, failure=diagnostic if fail else False)


def verify(d):
    root = repo(d)
    front = root / "compiler/actor-init"
    if d == "java":
        if opt.case != "all":
            raise ValueError("Java uses its complete focused JUnit suite")
        for name in ["snapshot.atto", "restart.atto", "reject.tsv"]:
            if (HERE / name).read_bytes() != (
                root / "src/test/resources/actor-init" / name
            ).read_bytes():
                raise ValueError("Java fixture drift: " + name)
        run("mvn", "-q", "-Dtest=ActorInitTest,ActorInitRestartTest", "test", cwd=root)
        print("java focused tests passed", flush=True)
        return {"focused JUnit suite": "passed"}
    for name in [
        "frontend.mjs",
        "compile.mjs",
        "check.mjs",
        "snapshot.atto",
        "restart.atto",
        "reject.tsv",
    ]:
        canonical = HERE / "template" if name == "compile.mjs" else HERE
        if (canonical / name).read_bytes() != (front / name).read_bytes():
            raise ValueError("shared file drift: " + name)
    run("node", front / "check.mjs")
    s = (HERE / "snapshot.atto").read_text()
    cases = [
        ("snapshot", s, "42|49"),
        (
            "changed",
            s.replace("40;", "51;").replace(
                "data.seed + data.step", "data.seed - data.step"
            ),
            "49|42",
        ),
        ("isolated", s.replace("define actor", "define isoactor"), "42|49"),
        (
            "order",
            s.replace(
                "pub async routine main",
                "fnc mark(int n): int { stdio.stdout.write(n); return n; }\npub async routine main",
            ).replace("step = step; seed = 40;", "step = mark(step); seed = mark(40);"),
            "24042|49",
        ),
        ("restart", (HERE / "restart.atto").read_text(), "44\n" + "42\n" * 16),
        (
            "failed",
            s.replace(
                "self.count = data.seed + data.step;",
                "if data.step != 2; do self.count = data.seed + data.step; fi",
            ),
            None,
        ),
    ]
    with tempfile.TemporaryDirectory() as t:
        tmp = Path(t).resolve()
        build(d, root, tmp)
        results = {}
        for case, source, expected in cases:
            if opt.case not in ("all", case):
                continue
            try:
                value = guest(d, tmp, case, source, case == "restart", case == "failed")
            except ValueError as exc:
                reason = {
                    "rs": "isolated/shared/untrusted scheduling",
                    "llvm": "'define isoactor' declarations",
                }.get(d, "E_UNSUPPORTED: isoactor scheduling" if d != "net" else None)
                if case != "isolated" or not reason or reason not in str(exc):
                    raise
                results[case] = "UNSUPPORTED"
                print(d, case, "UNSUPPORTED", flush=True)
                continue
            if expected is not None and value != expected:
                raise ValueError(f"{case}: got {value!r}, expected {expected!r}")
            results[case] = value if expected is not None else "rejected"
            print(d, case, repr(results[case]), flush=True)
        if not results:
            raise ValueError("unknown case")
        return results


if opt.source:
    d = opt.targets[0]
    with tempfile.TemporaryDirectory() as t:
        tmp = Path(t).resolve()
        build(d, repo(d), tmp)
        sys.stdout.write(
            guest(d, tmp, "custom", opt.source.read_text(), bool(opt.bindings))
        )
    sys.exit(0)

report = {}
for target in opt.targets:
    try:
        report[target] = verify(target)
    except Exception as exc:
        report[target] = {"error": str(exc)}
        print(target, "FAILED", exc, flush=True)
if opt.report:
    opt.report.write_text(json.dumps(report, indent=2) + "\n")
sys.exit(int(any("error" in x for x in report.values())))
