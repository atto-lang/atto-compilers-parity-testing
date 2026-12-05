# Wave 13: compiler parity and Volucro integration disposition

## Repository ownership

No new repository is required for the next execution milestone.

- Atto language semantics and checked IR: atto-spec and atto-common-source.
- Canonical guest cases and evidence: atto-platform-conformance.
- Differential compiler execution and normalization: this repository.
- Volucro guest ABI and ownership/physical-accounting contract: volucro/tenant-spec.
- Guest loader, Store lifecycle and runtime integration: volucro/tenant-vm.rs.
- Tenant/domain and OS/VM conformance: volucro/tenant-conformance.rs.
- Kernel enforcement: volucro/volucro-kernel, not the portable Wasmi runtime.

Existing overlapping work: Volucro tenant-spec #7/#8, tenant-vm.rs
#49/#52/#53/#55/#56/#58/#65 and tenant-conformance.rs #14/#16.
Use the existing dependency chains; do not create another VM, guest ABI or
test registry. A future mechanized-semantics repository is optional only
after an independent, reusable proof library needs a separate toolchain and
release lifecycle. Start in the existing spec formal directory instead.

## New scoped evidence

Volucro tenant-spec #8:
- model commit dc1f63095829236cc9c104f603e3ff766592ce0a;
- model blob a238e6a1650f40c4f782a6442dcf8da653262c95;
- contract commit 21a23172b34c6154210de8a25ac3773348bd147b.
- Z3: 10 UNSAT, 3 SAT mutation witnesses, 2 SAT feasibility checks.
- Scope: one same-tenant transfer, bounded mathematical byte counts,
  immutable other charges, separate destination reservation and actual copy,
  atomic transition assumptions. No production proof or guest receipt.

Rust #1440: head 24bfd52c65f1ab4211ac1599688db77619954892.
Nine candidate lint repairs cover the distinct diagnostics in run
47539192676 / job 145733387199. No compiler/lint gate suppressed.
Four expression rewrites were compared against their original abstract
truth tables locally (5,295 comparisons); this is not Rust compilation.
New head had 56 queued PR workflows at inspection. Actual Rust and guest
execution remains NOT_EXECUTED on the repaired head.

## Next executable milestone

1. Re-run Rust and Cranelift exact-head checks; distinguish material test
   failure from runner admission. Resolve remaining compiler and overlap gates.
2. Qualify producer-owned LLVM-to-Wasm scalar artifacts for the existing
   Volucro core-wasm.i64-v1 intake. The 72-case Atto lazy-division corpus
   remains the source oracle. Use per-case main wrappers only when required,
   retaining original corpus and adapted-source hashes separately.
3. Execute successful values as full signed i64 results. Require explicitly
   observed guest traps for fault cases; do not count loader rejection or
   arbitrary exit status as arithmetic fault evidence. Report typed fault
   categories only if the execution interface actually distinguishes them.
4. Bind independent producer and consumer revisions, artifact digest, actual
   execution steps and host profile. LLVM-to-Wasm through Wasmi is a VM
   interoperability lane, not a ninth independent compiler.
5. Extend to Rust-generated Wasm only after ABI compatibility is established.
   Keep actor Store persistence, physical quota, asynchronous scheduling,
   process confinement and kernel enforcement as distinct pending lanes.

No private source transferred. Rust, Cranelift and LLVM carrier allowlists
remain empty. Volucro's historical carrier capacity run 45904886467 had
runner=0 and steps=[]; it cannot establish available capacity.
No new repositories or merges. No full compiler parity claim.
