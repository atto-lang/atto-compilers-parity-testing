"""Run the backend entry points directly, including both hosts for the RS binary."""

import argparse
import json
import os
from pathlib import Path
import subprocess
import sys

HERE = Path(__file__).resolve().parent
REVISIONS = json.loads((HERE / "local-results.json").read_text())["checkouts"]
cli = argparse.ArgumentParser()
cli.add_argument("--root", type=Path, help="short directory names under this directory")
cli.add_argument(
    "--fetch",
    action="store_true",
    help="fetch public pinned commits into a new directory",
)
cli.add_argument(
    "--targets", nargs="+", choices=sorted(REVISIONS), default=list(REVISIONS)
)
opt = cli.parse_args()
if opt.fetch:
    if opt.root is None:
        cli.error("--fetch requires a new --root directory")
    opt.root.mkdir()
os.environ["CARGO_PROFILE_DEV_DEBUG"] = "0"


def name(d):
    return "atto-runtime.wasm" if d == "wasm" else "atto-source." + d


def root(d):
    return (opt.root / d).resolve() if opt.root else HERE.parent.parent / name(d)


def run(d, *args):
    subprocess.run(args, cwd=root(d), check=True, timeout=900)


def git(d, *args):
    return subprocess.check_output(
        ["git", *args], cwd=root(d), text=True, timeout=300
    ).strip()


required = set(opt.targets)
if "rs" in required:
    required.update(["wasm", "wasmtime"])
for d in sorted(required):
    pin = REVISIONS[d]
    if opt.fetch:
        root(d).mkdir()
        git(d, "init", "-q")
        git(
            d,
            "fetch",
            "-q",
            "--depth=1",
            "--no-tags",
            "https://github.com/atto-lang/" + name(d) + ".git",
            pin["commit"],
        )
        git(d, "checkout", "-q", "--detach", "FETCH_HEAD")
    commit, tree = git(d, "rev-parse", "HEAD", "HEAD^{tree}").splitlines()
    print("SOURCE_HEAD_TREE", d, commit, tree, flush=True)
    if opt.fetch and (commit != pin["commit"] or tree != pin["tree"]):
        raise ValueError("unexpected revision " + d)
    if d in ["c", "llvm", "rs"]:
        for file in ["native.atto", "native.py"]:
            if (root(d) / "compiler/actor-init" / file).read_bytes() != (
                HERE / "scalar" / file
            ).read_bytes():
                raise ValueError("native fixture drift " + d + " " + file)
    if d not in ["java", "wasm", "wasmtime"]:
        for f in [
            "snapshot.atto",
            "restart.atto",
            "reject.tsv",
            "frontend.mjs",
            "check.mjs",
            "compile.mjs",
        ]:
            expected = HERE / "template" / f if f == "compile.mjs" else HERE / f
            if (
                expected.read_bytes()
                != (root(d) / "compiler/actor-init" / f).read_bytes()
            ):
                raise ValueError("experimental fixture drift " + d + " " + f)
        run(d, "node", "compiler/actor-init/check.mjs")

for d in opt.targets:
    print("EXECUTING", d, flush=True)
    if d in ["llvm", "rs", "c"]:
        hosts = (
            [
                root("wasm") / "tests/actor-init/run.mjs",
                root("wasmtime") / "tests/actor-init/run.py",
            ]
            if d == "rs"
            else []
        )
        run(d, sys.executable, "compiler/actor-init/native.py", d, *hosts)
    elif d == "java":
        args = ["--root", opt.root.resolve()] if opt.root else []
        run(d, sys.executable, HERE / "verify.py", "--targets", "java", *args)
    elif d == "js":
        run(
            d,
            "node",
            "--test",
            "tests/worker-init.test.mjs",
            "tests/actor-worker.test.mjs",
            "tests/actor-memory-group.test.mjs",
        )
    elif d == "wasm":
        run(
            d,
            "node",
            "--test",
            "tests/actor-init/startup.test.mjs",
            "tests/browser-tenant-actor-types.test.mjs",
            "tests/browser-tenant-main-i64.test.mjs",
        )
    elif d == "wasmtime":
        run(d, sys.executable, "tests/actor-init/test_startup.py")
    elif d == "forge":
        run(d, "bash", "verification/actor_startup.sh")
    elif d == "net":
        run(d, "bash", "compiler/actor-init/native.sh")
    elif d in ["rust", "cranelift"]:
        run(
            d,
            "cargo",
            "test",
            "--locked",
            "--test",
            "actor_init" if d == "rust" else "actor_scalar_profile_v1",
        )
    else:
        raise ValueError(d)
    print("PASSED", d, flush=True)
