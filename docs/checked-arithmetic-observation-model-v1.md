# Bounded checked arithmetic refinement model

The signed i8 reference performs add, subtract, multiply and truncating division in a wider signed i16 domain. It distinguishes a valid representable result, overflow and division by zero. The executable reference compares Rust's checked operations for every pair of signed i8 values; four negative controls detect wrapping, saturation, conflating division by zero with overflow, and accepting the signed minimum divided by minus one. These are bounded host-reference results, not a proof of Atto compiler lowering, i64 semantics, or trap ABI equivalence.

Run `rustc --edition=2021 -D warnings -O --test tests/checked_arithmetic_observation_model_v1.rs -o /tmp/checked-model && /tmp/checked-model --nocapture`.
