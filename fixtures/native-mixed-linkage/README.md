# Mixed native scalar linkage fixture

Restricted Linux x86-64 test, not production package discovery or ABI authentication.
The actual Atto consumer is independently compiled by one backend, provider A by
that backend, provider B by the other. The small C ABI adapter is linked with
provider B, not the consumer. No symbol rewriting or provider source substitution.
The two ABI directions are tested independently. Full-width and malformed outcome
controls use trusted deterministic test stubs; actual native arithmetic failure
controls use real compiler-generated provider objects. Dynamic replacement is
between process executions, not live unloading.

Pinned CI uses exact public compiler commits and no cross-organization credentials.
The portable mapping is status 0 success, 1 overflow, 2 division by zero, 3 invalid.
Forge effect 65537/65538 maps to 1/2; unknown effects or nonzero integer tags
cannot produce success. Forge output carrier is always initialized; on error it
contains zero value and a nonzero effect. Cranelift's out pointer stays unchanged
on error. The portable status is an adapter contract, not a universal compiler ABI.
LLVM direct-return trapping ABI is excluded from these fallible mixed calls.

Actual provider fault coverage differs: Forge admits division and overflow; the
restricted Cranelift namespace provider currently admits checked addition,
subtraction and multiplication, not division. Verify its division source denial
and execute overflow. Both bridges also normalize division status in stub controls.
