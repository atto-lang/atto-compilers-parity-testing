"""Validate the exact shared reference, never actual guest certification."""
import hashlib
import json
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parent
M = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))

def require(condition, message):
    if not condition:
        raise RuntimeError(message)

require(M["schema_version"] == 1 and M["scope"] == "REFERENCE_ONLY_NOT_GUEST_CERTIFICATION", "wrong scope")
require(M["receipt_count"] == 80 and M["terminal"] == "REPLAY-CONTRACT-DONE", "wrong receipt contract")
require(M["logical_capacity_max"] == 2097152 and M["chunk_max"] == 65536, "wrong payload bounds")
expected_files = {
    "ReplayAckOrder.smt2": [
        "65e65999bb4509a694942c3fa8371f02d0caec2f",
        5,
        2
    ],
    "ReplayWindowTransitions.smt2": [
        "946b4ef3c6d2410c47010c6318a09c68df4544b0",
        9,
        4
    ],
    "ReplayIndexDomain.smt2": [
        "5f631876462079c46e44f85ff243d93bfbc3490f",
        4,
        2
    ],
    "ReplayStorageExtent.smt2": [
        "cb540c991613ee2790c1f4cf2511f1e793206c59",
        5,
        3
    ],
    "ReplayAppendTransaction.smt2": [
        "d6fd4410704d07abcfe2a5d903f895f7368e3668",
        6,
        4
    ],
    "ReplayBoundedCommit.smt2": [
        "ee7d27d5e10bc6aa9e61c4eb68fd5c451d90ebaa",
        7,
        5
    ],
    "expected-receipts.txt": [
        "38764f123ff2f3e651c63278391a6279909aea20"
    ],
    "native-replay-stream-contract.atto": [
        "c38dde38a38d061f31b1455568e9162d5703022b"
    ],
    "replay_stream.atto": [
        "d223d1ac27c0684214173a8d87429f5aae5484ec"
    ]
}
require(len(M["files"]) == len(expected_files), "wrong inventory size")
require({f["name"] for f in M["files"]} == set(expected_files), "wrong inventory")
total = [0, 0]
for item in M["files"]:
    name = item["name"]
    pin = expected_files[name]
    data = (ROOT / name).read_bytes()
    blob = hashlib.sha1(b"blob " + str(len(data)).encode("ascii") + b"\0" + data).hexdigest()
    require(blob == item["git_blob_sha1"] == pin[0], "wrong blob: " + name)
    if len(pin) == 3:
        require(item["expected"] == {"unsat":pin[1],"sat":pin[2]}, "wrong solver contract: " + name)
        result = subprocess.run(["z3", "-smt2", str(ROOT / name)], capture_output=True, timeout=30, check=True)
        require(not result.stderr, "solver stderr: " + name)
        require(result.stdout == b"unsat\n" * pin[1] + b"sat\n" * pin[2], "wrong solver transcript: " + name)
        total[0] += pin[1]
        total[1] += pin[2]
        print(name, item["expected"])
    else:
        require("expected" not in item, "unexpected solver contract: " + name)
source = (ROOT / "native-replay-stream-contract.atto").read_text(encoding="utf-8")
labels = re.findall(r',\s*"([a-z0-9-]+)"\);', source)
require(len(labels) == len(set(labels)) == 80, "wrong source labels")
expected = "".join("REPLAY-PASS|" + x + "\n" for x in labels) + "REPLAY-CONTRACT-DONE\n"
require((ROOT / "expected-receipts.txt").read_bytes() == expected.encode("ascii"), "wrong receipt order")
require(total == [36, 20], "wrong total")
print("REPLAY_REFERENCE_PASS unsat=36 sat=20 receipts=80 guest_executed=0")
