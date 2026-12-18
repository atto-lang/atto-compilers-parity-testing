# Draft native object / source map binding reference v1

Related: atto-source.rs #456, #1668, #1669. This is a backend-neutral reference, not a compiler implementation, release attestation, or guest execution receipt. The existing CI artifact_receipt contract applies to guest test ZIP provenance and is independent.

The exact manifest consists of 184 ASCII bytes, three LF-terminated lines:
- atto.native.bundle.v1
- object-sha256= followed by 64 lowercase hexadecimal characters
- source-map-sha256= followed by 64 lowercase hexadecimal characters

Each digest covers the complete raw, nonempty artifact bytes; no JSON reserialization, path interpretation, whitespace normalization, or role exchange. Verify exact canonical bytes and an independently trusted SHA-256 of the complete manifest, then use the verified byte buffers, not a reopened path. An attacker who controls the expected digest can replace both files and recompute all hashes; authenticity is not provided by this contract. Filesystem admission, size budgets, source snapshot identity, target ABI, signatures, replay policy, and loader integration are separate requirements. Proposed native directory publication must stage all three files before rename; the current Rust #1669 only publishes two.

Local execution: Node 22.16.0 2/2 tests, 4096 bindings and 20480 mutation rejections; Java 21.0.12.1 independent aggregate match 27a3406378463817af65b05f6803841eb6dacfcfdd6bb1cf27f98763b2ed2c2b. Z3 4.13.3.0 abstract equality model 5 UNSAT and 4 SAT, no cryptographic proof. Commands from this directory: node --test bundle-binding-v1.test.mjs; java BindingOracle.java; z3 -smt2 binding.smt2. Expected transcript: five unsat then four sat. No production backend execution claimed.

Next: implement with standard SHA-256 libraries in native publisher and consumers; add exact-head CI and cross-backend verification receipts. No private source export.
