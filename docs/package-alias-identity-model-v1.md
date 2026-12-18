# Package alias singleton compatibility (candidate)

AttoLang canonical package names must not silently split stateful module identity when a historical name is retained. For a **declared singleton profile**, admit compatibility only if both observed records exist and agree in version, artifact identity, instance identity and execution profile. Equality of version alone is insufficient. Instance identity is process/loader scoped, not a universal cross-process identifier. Stateless or intentionally isolated modules require a separately declared contract.

The standalone Rust reference model enumerates 16 abstract complete states plus missing evidence. The earlier independent model covered 289 pairs, 867 assertions and five defective gates. This finite abstraction does not prove npm resolution, Java class loading, ABI or guest behavior. The actual Wasm local file-dependency experiment in atto-source.wasm #554 is one concrete profile, not a registry migration or all-import certification.

Run: `rustc --edition=2021 -D warnings --test tests/package_alias_identity_model_v1.rs -o /tmp/package-alias-model && /tmp/package-alias-model --nocapture`.
