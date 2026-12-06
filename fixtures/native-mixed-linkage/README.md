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

The original Cranelift provider pin rejected division. The extended lane uses
the exact #726 provider compiler pin, separately from the #719 consumer
compiler pin, to execute checked division and overflow in both directions,
in static and dynamic executables. This deliberately tests compatible
provider changes across compiler revisions, not a single integrated compiler
revision. The two original compiler pins and the new provider pin are
independently verified. Status normalization remains explicit.
