# Custos Reference Documentation

> **Master Specification:** [`../../Custos.md`](../../Custos.md) · **Docs Hub:** [`../README.md`](../README.md) · **Architecture:** [`../architecture/README.md`](../architecture/README.md) · **Developer Hub:** [`../development/README.md`](../development/README.md)

The `docs/reference/` directory is the concise technical lookup center for Custos: tables, schemas, naming rules, invariants, and plain-language definitions.

---

## Reference Index

| Reference Document | Scope & Focus | Primary Audience |
| :--- | :--- | :--- |
| **[System Invariants](system-invariants.md)** | The 14 core system invariants (`INV-01` to `INV-14`), 5 engineering rules, and automated compile/runtime checks. | All contributors, security reviewers, engine developers |
| **[Naming Conventions](naming-conventions.md)** | Standardized casing, prefixes, and identifier rules across crates, modules, RPC endpoints, database tables, and metrics. | Rust developers, API designers, workbench authors |
| **[Schema & Type Mapping](schema-and-type-mapping.md)** | Wire contracts, JSON Schema to Rust struct mappings, error taxonomy, and SQLite table schemas. | Protocol implementers, frontend & SDK developers |
| **[Canonical Glossary](glossary.md)** | Plain-language definitions of Custos concepts (`Boss`, `Specialist Bot`, `Workbench`, `ActionIntent`, `ExecutionPermit`, `CompletionGate`, etc.) plus legacy alias mappings. | All contributors, documentation writers, new developers |
| **[Remote Compute Specification](remote-compute.md)** | Adapter contracts, mock vs. live verification, and host lifecycle for Colab, Kaggle, and SSH/GPU pods. | Compute infrastructure developers |
| **[Tool Output Bounds](tool-output-cap.md)** | Streaming memory limits via `LimitedWriter`, truncation semantics, and UTF-8 safety under heavy tool output. | Runtime & agent-loop engineers |

---

## Reference Document Rules

1. **Lookup-Oriented:** Prefer tables, matrices, and short alphabetical definitions over long essays.
2. **Clear Standard Terminology:** Define internal type names alongside plain-English explanations; avoid unexplained acronyms.
3. **Aligned with `Custos.md`:** If any ambiguity exists, [`Custos.md`](../../Custos.md) is the authoritative specification.
4. **Evergreen:** Avoid ephemeral dates or temporary phase tags in prose or filenames.
