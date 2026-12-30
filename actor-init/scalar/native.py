"""Exercise the installed backend's regular CLI, without the Node startup frontend."""

from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess
import os
import platform
import sys

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
TARGET = sys.argv[1]
EXE = {"c": "attoc-c", "llvm": "atto-llvm", "rs": "attoc"}[TARGET]
compiler = ROOT / "target/debug" / EXE
source = (HERE / "native.atto").read_text()


def run(*cmd):
    return subprocess.run(
        cmd, cwd=ROOT, check=True, stdout=subprocess.PIPE, timeout=300
    ).stdout


def build(src, work):
    path = work / "input.atto"
    path.write_text(src)
    output = work / {"c": "guest.c", "llvm": "guest.ll", "rs": "guest.wasm"}[TARGET]
    cmd = [compiler, path, "-o", output]
    if TARGET == "llvm":
        cmd.append("--emit-llvm")
    return cmd, output


def guest(src):
    with TemporaryDirectory() as t:
        work = Path(t).resolve()
        cmd, out = build(src, work)
        run(*cmd)
        if TARGET == "rs":
            if len(sys.argv) > 2:
                first = run("node", sys.argv[2], out)
                if first != run(sys.executable, sys.argv[3], out):
                    raise RuntimeError("host disagreement")
                return first
            return run("node", HERE / "native-host.mjs", out)
        binary = work / "app"
        if TARGET == "c":
            run(
                "clang",
                "-std=c11",
                "-DATTO_PORTABLE_CHECKED",
                "-Iruntime",
                out,
                "runtime/atto_rt.c",
                "-o",
                binary,
            )
        elif platform.system() == "Linux" and platform.machine() == "x86_64":
            run(compiler, work / "input.atto", "-o", binary)
        else:
            run(
                "clang", "-O2", "-pthread", out, "runtime/actor_runtime.c", "-o", binary
            )
        return run(binary)


os.environ["CARGO_PROFILE_DEV_DEBUG"] = "0"
run("cargo", "build", "--locked", "--bin", EXE)
if guest(source) != b"24442":
    raise RuntimeError("effects or snapshot mismatch")
two = source.replace(
    "a.send(0);",
    "val b = spawn Worker() with { init { seed = 58; step = step; } }; a.send(0); b.send(0);",
)
if guest(two) not in [b"2444249", b"2444942"]:
    raise RuntimeError("sibling snapshots disagree")
bad = [
    ("step = mark(step);", "", "E_INIT_MISSING"),
    ("step = mark(step);", "extra = 1;", "E_INIT_UNKNOWN"),
    ("step = mark(step);", "seed = 1;", "E_SPAWN_OPTION_DUPLICATE"),
    ("int step;", "int seed;", "E_INIT_DUPLICATE"),
    ("int step;", "bool step;", "E_INIT_TYPE"),
    ("step = mark(step);", "step = true;", "E_TYPE"),
    ("const data", "let data", "E_INIT_TAKE"),
    ("take_init()", "take_init(1)", "E_INIT_TAKE"),
    ("data.step", "data.bad", "E_INIT_UNKNOWN"),
    (
        "stdio.print(self.total",
        "const again = self.take_init(); stdio.print(self.total",
        "E_INIT_TAKE",
    ),
    (
        " with { init { step = mark(step); seed = mark(calculate(42)); } }",
        "",
        "E_INIT_MISSING",
    ),
]
for before, after, code in bad:
    with TemporaryDirectory() as t:
        if before not in source:
            raise RuntimeError(before)
        cmd, out = build(source.replace(before, after), Path(t).resolve())
        p = subprocess.run(cmd, cwd=ROOT, capture_output=True, timeout=10)
        if p.returncode != 1 or code.encode() not in p.stderr or out.exists():
            raise RuntimeError((before, code, p.returncode, p.stderr))
print(
    TARGET,
    "ordered dynamic startup, independent snapshots and",
    len(bad),
    "rejections passed",
)
