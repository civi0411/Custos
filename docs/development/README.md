# Custos Developer Hub & Engineering Manual

> **Source of Truth:** [`../../Custos.md`](../../Custos.md) · **Docs Hub:** [`../README.md`](../README.md) · **Architecture:** [`../architecture/README.md`](../architecture/README.md) · **Reference:** [`../reference/README.md`](../reference/README.md)

This directory is the practical engineering manual for contributors working across the Custos Rust workspace and Tauri/React desktop application.

---

## 1. Monorepo Topology (18 Cargo Packages + Desktop UI)

```text
Custos/
├── platform/
│   ├── contracts/      # Ring 0: pure domain models, state machines & port traits (zero I/O)
│   ├── storage/        # Ring 1: single-writer SQLite WAL, migrations (0001..0056), CAS store
│   ├── integrations/   # Ring 1: model providers, OS sandboxes, PTY terminal, MCP, compute relays
│   └── engine/         # Ring 2: TaskRuntime, AuthorityEngine, OI Pareto selector, CompletionGate
├── workbenches/
│   ├── assistant/      # Copilot workbench (built-in): drafts, outbox, standing grants, automations
│   ├── coding/         # Coding workbench: Git worktrees, diffs, patch bundles, test oracles
│   ├── research/       # Research workbench: studies, literature, claims, notebooks, synthesis
│   └── quant/          # Quant workbench: Alpha Studio, air-gapped backtests, tearsheets, risk audits
├── sdk/
│   ├── protocol/       # Transport-neutral JSON-RPC envelopes & event schemas
│   └── client-rust/    # Async Rust client SDK
├── apps/
│   ├── daemon/         # custos-daemon: sole composition root & Local API server
│   ├── cli/            # custos CLI binary
│   ├── cloud/          # Optional cloud relay & sync services
│   └── desktop/
│       ├── native/     # Tauri v2 native host
│       └── ui/         # React 19, TypeScript, Tailwind CSS v4, Vite desktop UI
├── tests/
│   ├── contract/       # Wire schema & migration resilience tests
│   ├── e2e/            # End-to-end governed execution & proof closure suites
│   ├── desktop/        # canvas-smoke.mjs deterministic UI/architecture suite
│   └── testkit/        # Shared deterministic test fixtures
└── xtask/              # Automated boundary, layering & <= 600 LOC gates
```

---

## 2. Engineering Guide Index

| Document | Purpose |
| :--- | :--- |
| [`engineering-standards.md`](engineering-standards.md) | Five Golden Rules, supply-chain checks, secret redaction, and observability standards. |
| [`testing-and-verification.md`](testing-and-verification.md) | 5-tier test pyramid, crash recovery matrix, and anti-tampering gates. |
| [`desktop-ui-verification.md`](desktop-ui-verification.md) | Desktop UI quality gates, canvas smoke checks, and Zero-Mock rules. |
| [`codebase-architecture.md`](codebase-architecture.md) | Physical file and module inventory across workspace crates. |
| [`runtime-composition-baseline.md`](runtime-composition-baseline.md) | Daemon startup dependency injection and bootstrap phases. |
| [`api-surface-baseline.md`](api-surface-baseline.md) | Complete JSON-RPC endpoint surface (`v1.*`) and storage bindings. |
| [`workbench-control-inventory-panels.md`](workbench-control-inventory-panels.md) | UI control and inspector panel inventory across workbenches. |
| [`optional-features-status.md`](optional-features-status.md) | Status of optional crates, feature flags, and external adapters. |
| [`test-baseline.md`](test-baseline.md) | Recorded test baseline and suite expectations. |
| [`upstream-source-map.md`](upstream-source-map.md) | Provenance map of adopted upstream patterns. |

---

## 3. Mandatory Verification Commands

```bash
# 1. Architecture boundaries, layering & <= 600 LOC ceiling check
cargo xtask check-boundaries

# 2. Desktop UI TypeScript + Vite build & Canvas Smoke Suite
npm --prefix apps/desktop/ui run build
node tests/desktop/canvas-smoke.mjs

# 3. Rust workspace compilation & persona/kernel tests
cargo test -p custos-daemon
```
