# Evidence integrity

Normative proposed security gates; not implementation evidence.

Require explicit expected outputs and failure classes, deterministic seeds, bounded resource limits, backend version and exact head/tree receipts. Include cross-tenant ID collisions, stale epoch after restart, malformed snapshots, duplicate command with changed payload, quorum loss and unsafe membership changes.

Acceptance: executable positive and negative controls, exact-head CI, no unsupported capability reported as pass.
