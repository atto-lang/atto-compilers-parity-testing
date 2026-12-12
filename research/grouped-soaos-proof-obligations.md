# Grouped SoAoS geometry: proof obligations (research)

This note refines the existing data-layout-abi-v1 contract, not a new normative ABI. Group and member ordering are ABI-significant. The reference model uses one contiguous backing allocation with aligned segment starts; implementations using separate allocations must compare segment-relative offsets instead.

## Arithmetic argument

Let each field f have positive size s_f and power-of-two alignment a_f. For group g, let A_g=max a_f, o_f be its aligned member offset, and S_g the final aligned group stride. All additions, multiplication and rounding must be representable before publishing the plan.

Within a group, construct member offsets in declaration order by rounding the previous member end upward. Induction on the member prefix establishes disjoint half-open member intervals and o_f+s_f <= S_g. Since S_g is a multiple of A_g and every a_f divides A_g, any row's aligned start preserves each member alignment.

For N rows, segment g occupies [B_g, B_g+N*S_g), where B_g is aligned to A_g and is no earlier than the preceding segment end. Induction on the group prefix establishes disjoint segment intervals. For 0 <= i < N, the field interval [B_g+i*S_g+o_f, B_g+i*S_g+o_f+s_f) lies within the segment since o_f+s_f <= S_g and (i+1)*S_g <= N*S_g. Distinct rows are disjoint because their complete row intervals are disjoint. Distinct groups are disjoint by the segment induction. This proves geometric non-overlap under the stated assumptions; no runtime loan or alias guarantee follows without provenance and lifetime checks.

For N=0 no field address may be formed; layout metadata is not a pointer. Checked arithmetic is required even for alignment rounding. No tail or padding bytes are live field values.

## Parallel refinement

For row-disjoint mutable ranges over the same immutable layout plan and allocation generation, the non-overlap argument extends across groups. It does not grant mutable access in the presence of other loans, relocation, resizing, cancellation, or device work. Require an exclusive parent loan, disjoint child ranges, and join/retirement before returning the parent loan. For GPU dispatch the allocation must remain live until completion is confirmed, not merely until cancellation is requested.

## Evidence

The executable reference covers all ordered partitions of a fixed four-field mixed-width schema; checked 32/64-bit capacity limits, invalid inputs and four geometry mutations. It is bounded testing, not a mechanized proof of any backend. The general argument above is a paper proof subject to its assumptions. Next: independent implementation comparison, target-specific alignment/budget rules, checked native arithmetic, ownership-state refinement and real guest execution. Do not infer SIMD or GPU speedup from geometric correctness.
