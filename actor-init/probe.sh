#!/usr/bin/env bash
# Run from the sibling checkout directory. Pass --short for abbreviated names.
set -euo pipefail
input="$(cd "$(dirname "$0")" && pwd)/snapshot.atto"
prefix=atto-source.
if [[ ${1:-} == --short ]]; then prefix=; fi
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
for d in compcert gcc haskell lean mlir ocaml qbe zig; do
  root="$prefix$d"
  bin="$tmp/attoc-$d"
  case "$d" in
    gcc|mlir) clang++ '-DATTO_VERSION="0.0.0-scaffold"' "$root/src/main.cpp" -o "$bin" ;;
    qbe) clang '-DATTO_VERSION="0.0.0-scaffold"' "$root/src/main.c" -o "$bin" ;;
    haskell) ghc -outputdir "$tmp" -o "$bin" "$root/app/Main.hs" ;;
    lean) (cd "$root" && lake build); bin="$root/.lake/build/bin/attoc-lean" ;;
    compcert|ocaml) cp "$root/bin/main.ml" "$tmp/main.ml"; ocamlopt "$tmp/main.ml" -o "$bin" ;;
    zig) zig build-exe "$root/src/main.zig" -femit-bin="$bin" ;;
  esac
  "$bin" --version | grep "^attoc-$d "
  code=0
  "$bin" "$input" >"$tmp/out" 2>"$tmp/err" || code=$?
  [[ $code == 2 && ! -s "$tmp/out" ]]
  grep -F "ATTO-E-CAPABILITY-UNSUPPORTED: attoc-$d " "$tmp/err"
done
node --test "${prefix}hdl/tests/grouped-spawn-admission.test.mjs"
if node "${prefix}realtime/bin/atto-rt-compile.mjs" --verify=strict "$input" "$tmp/guest.c" >"$tmp/result" 2>&1; then exit 1; fi
grep E_VERIFY_UNSUPPORTED "$tmp/result"
[[ ! -e "$tmp/guest.c" ]]
(
  cd "${prefix}mini"
  CARGO_PROFILE_DEV_DEBUG=0 cargo build --locked
  if target/debug/atto-mini emit-object <"$input" >"$tmp/guest.o" 2>"$tmp/mini"; then exit 1; fi
  grep E_MINI_PARSE "$tmp/mini"
  [[ ! -s "$tmp/guest.o" ]]
)
