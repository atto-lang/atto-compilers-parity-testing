#!/usr/bin/env bash
set -euo pipefail
cpp_root=${1:?LLVM src/main/cpp directory}
java_root=${2:?Java src/main/java directory}
root=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
javac -Xlint:all -Werror -d "$tmp" "$java_root/dev/oreslang/runtime/HeterogeneousDataLayout.java" "$root/ReservationJava.java"
java -cp "$tmp" ReservationJava > "$tmp/java.txt"
for opt in 0 2; do
    "${CXX:-c++}" -std=c++17 -O"$opt" -Wall -Wextra -Wpedantic -Werror -fsanitize=address,undefined -fno-omit-frame-pointer -I"$cpp_root" "$root/reservation_native.cpp" -o "$tmp/native"
    "$tmp/native" > "$tmp/native.txt"
    cmp "$tmp/java.txt" "$tmp/native.txt"
    grep -Fx 'END 25350 646425 33800' "$tmp/native.txt"
    echo "RESERVATION_DIFFERENTIAL_PASS O$opt"
done
