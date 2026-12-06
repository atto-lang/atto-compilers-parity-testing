#!/usr/bin/env python3
"""Native metadata differential adapter; compile and link every positive case.

Forge's current callable ABI supports eight internal formals, not sixteen.
The max-arity case is reported as UNSUPPORTED, never a parity pass.
"""
import argparse
import base64
import hashlib
import json
import pathlib
import re
import resource
import signal
import subprocess
import tempfile

def run(argv, timeout=30):
    return subprocess.run(argv, capture_output=True, timeout=timeout, check=False)

def ok(result, label):
    if result.returncode != 0:
        raise AssertionError(f"{label}: {result.returncode} {result.stderr[:2000]!r}")

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("backend", choices=["llvm", "forge"])
    parser.add_argument("compiler", type=pathlib.Path)
    parser.add_argument("corpus", type=pathlib.Path)
    parser.add_argument("sha256")
    parser.add_argument("--clang", default="clang")
    args = parser.parse_args()
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    data = args.corpus.read_bytes()
    assert hashlib.sha256(data).hexdigest() == args.sha256
    assert len(data) <= 262144 and data.endswith(b"\n") and b"\r" not in data
    ids = set()
    counts = dict(cases=0, executions=0, rejections=0, traps=0, unsupported=0)
    entry = "atto_metadata_entry" if args.backend == "llvm" else "oresforge_entry"
    with tempfile.TemporaryDirectory(prefix="atto-metadata-native-") as work:
        work = pathlib.Path(work)
        source = work / "main.atto"
        artifact = work / ("main.ll" if args.backend == "llvm" else "main.s")
        harness = work / "harness.c"
        binary = work / "guest"
        harness.write_text('#include <stdio.h>\n#include <stdint.h>\n#include <inttypes.h>\nextern int64_t '+entry+'(void);\nint main(void){printf("%" PRId64 "\\n", '+entry+'());return 0;}\n')
        for row in data[:-1].decode("ascii").split("\n"):
            ident, want, encoded = row.split("\t")
            assert re.fullmatch(r"[a-z0-9-]+", ident) and ident not in ids
            assert re.fullmatch(r"reject|trap|0|-?[1-9][0-9]*", want)
            ids.add(ident)
            decoded = base64.b64decode(encoded, validate=True)
            assert base64.b64encode(decoded).decode("ascii") == encoded
            assert 0 < len(decoded) <= 4096
            decoded.decode("utf-8", errors="strict")
            source.write_bytes(decoded)
            cmd = [str(args.compiler.resolve())]
            cmd += ["--experimental-metadata-scalar-v1", str(source)] if args.backend == "llvm" else ["emit-metadata-scalar-asm-v1", "x86_64", str(source)]
            compiled = run(cmd)
            counts["cases"] += 1
            unsupported = args.backend == "forge" and ident == "max-arity"
            if want == "reject" or unsupported:
                assert compiled.returncode == 1 and compiled.stdout == b"" and b"E_METADATA_CLOSED" in compiled.stderr, (ident, compiled.returncode, compiled.stdout[:100], compiled.stderr[:2000])
                counts["unsupported" if unsupported else "rejections"] += 1
                continue
            ok(compiled, ident+" compile")
            assert compiled.stdout, ident
            artifact.write_bytes(compiled.stdout)
            for optimization in ["-O0", "-O2"]:
                binary.unlink(missing_ok=True)
                linked = run([args.clang, optimization, str(artifact), str(harness), "-o", str(binary)])
                ok(linked, ident+" link "+optimization)
                result = run([str(binary)])
                if want == "trap":
                    assert result.returncode in (-signal.SIGILL, -signal.SIGTRAP) and not result.stdout, (ident, result.returncode, result.stdout, result.stderr)
                    counts["traps"] += 1
                else:
                    ok(result, ident+" guest "+optimization)
                    assert result.stdout == (want+"\n").encode("ascii"), (ident, want, result.stdout)
                counts["executions"] += 1
    assert counts["cases"] == 90 and counts["rejections"] == 13
    assert counts["unsupported"] == (1 if args.backend == "forge" else 0)
    assert counts["executions"] == (76 if args.backend == "forge" else 77)*2
    assert counts["traps"] == 20
    print("METADATA_NATIVE_DIFFERENTIAL "+json.dumps(dict(backend=args.backend, **counts), sort_keys=True))

if __name__ == "__main__":
    main()
