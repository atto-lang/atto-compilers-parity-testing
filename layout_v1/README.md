# Mixed-width layout corpus v1

The same input stream drives Forge and Rust host planners. The schema is u8, i64, u16 with natural alignment. The columns are layout (0 AoS, 1 SoA, 2 AoSoA), lane width and logical rows. The oracle checks lengths, record or tile stride and every live field offset in row order. Adapters also check the first invalid row and field.

SoA uses two separate measures. For one row the live columns end at byte 18 and an eight-byte aligned reservation ends at 24. Compare Rust total_bytes against Forge occupied_bytes. Forge also reports allocation_bytes and alignment. Padding never grants access to another row.

## Reproduce

Run from this directory with Rust 1.88+, GNU timeout, Linux libz3.so.4, a C++17 compiler and clean source checkouts. Set FORGE and RUST to absolute repository paths. Use a disposable Rust checkout for the example.

```sh
set -eu
test "$(git -C "$FORGE" rev-parse HEAD)" = 1b5da05febd4544188c32ebffa4f233188bb0757
test "$(git -C "$RUST" rev-parse HEAD)" = 4cb9902b8e19246c87ffd6de8a4249ac1072920f
test "$(git hash-object "$FORGE/include/atto/array_physical_layout.hpp")" = 2a033b3d764816f54361b5d46ad9e23b8304ab97
g++ -std=c++17 -Wall -Wextra -Werror -fsanitize=undefined -fno-sanitize-recover=all -I"$FORGE/include/atto" forge.cpp -o forge
rustc --edition 2021 check.rs -o check
./check forge ./forge
rustc --edition 2021 prove.rs -C link-arg=-l:libz3.so.4 -o prove
./prove
mkdir -p "$RUST/examples"
test ! -e "$RUST/examples/layout_v1.rs"
cp rust.rs "$RUST/examples/layout_v1.rs"
cargo build --manifest-path "$RUST/Cargo.toml" --example layout_v1 --target-dir "$PWD/build"
./check rust ./build/debug/examples/layout_v1
```

## Evidence and limits

- Forge header at the pinned blob above, Linux x86-64, GCC 14.2 with UBSan. All 2,197 cases matched, including 2,041 rejections.
- Rust adapter is NOT_EXECUTED. No guest, parser, allocation, target-specific quota or other backend result is implied.
- Z3 4.13.3 checks 11 fixed lane widths over unbounded mathematical integers. Each width has three auxiliary lemmas, reconstruction, three alignment and containment checks and nine pairwise interval checks. All 176 negations returned UNSAT. Removing tile capacity or moving the first column into the second gave 22 SAT controls.
- The model excludes machine overflow. The corpus includes maximum u64 row counts but does not exhaust overflow boundaries. Invalid widths cover 0 through 2048 outside the allowed set. Source-level negative and non-integer constants need separate parser tests.
