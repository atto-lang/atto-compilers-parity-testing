"""Compare a planner subprocess against closed-form mixed-width geometry."""
import subprocess
import sys

WIDTHS = tuple(1 << n for n in range(11))
CASES = [(k, 1, n) for k in (0, 1) for n in range(33)]
for w in WIDTHS:
    CASES.extend((2, w, n) for n in sorted({0, 1, 3, 5, 8, w-1, w, w+1, 2*w}))
CASES.extend((2, w, 1) for w in range(2049) if w not in WIDTHS)
CASES.extend((k, 1, 2**64-1) for k in range(3))


def expected(kind, width, rows, backend):
    if width not in WIDTHS or rows == 2**64-1:
        return "reject"
    count = (1, rows, width)[kind]
    base = ((count + 7) // 8) * 8
    starts = (0, base, base + 8*count)
    end = base + 10*count
    stride = 0 if kind == 1 else 8*((end+7)//8)
    occupied = end if kind == 1 else stride*((rows+width-1)//width)
    reserved = 8*((occupied+7)//8)
    values = [occupied, stride] if backend == "rust" else [occupied, reserved, 8, stride]
    for row in range(rows):
        tile, lane = divmod(row, width) if kind != 1 else (0, row)
        values.extend(tile*stride + start + lane*size for start, size in zip(starts, (1,8,2)))
    return " ".join(map(str, values))


if __name__ == "__main__":
    _, backend, binary = sys.argv
    if backend not in ("forge", "rust"):
        raise ValueError(backend)
    data = "".join("%d %d %d\n" % c for c in CASES)
    results = subprocess.run([binary], input=data, text=True, capture_output=True,
                             timeout=30, check=True).stdout.splitlines()
    if len(results) != len(CASES):
        raise SystemExit("incomplete or extra results")
    for case, result in zip(CASES, results):
        target = expected(*case, backend)
        if result != target:
            raise SystemExit(f"{case}: expected {target[:100]}, received {result[:100]}")
    print(backend, len(results), "passed", results.count("reject"), "expected rejections")
