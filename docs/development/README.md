# Custos Developer Hub & Engineering Manual

[Đối chiếu source, đường thực thi và kiểm thử kiến trúc](custos-source-audit-and-refactor.md)

Bắt đầu triển khai và tra các gói công việc tại [Custos Master Plan](custos-master-plan.md).

> **Master Specification:** [`../../Custos.md`](../../Custos.md) · **Docs Hub:** [`../README.md`](../README.md) · **Architecture:** [`../architecture/README.md`](../architecture/README.md) · **Reference:** [`../reference/README.md`](../reference/README.md)

This directory is the practical engineering manual for contributors working across the Custos Rust workspace, Desktop Studio, Mobile Companion, and Website.

---

## 1. Monorepo Layout (18 Cargo Packages + Apps)

```text
Custos/
├── platform/
│   ├── contracts/      # Core domain types, state machines & traits (pure, zero I/O)
│   ├── storage/        # Single-writer SQLite persistence, migrations & content store
│   ├── integrations/   # AI model providers, OS sandboxes, PTY terminal, MCP, remote compute
│   └── engine/         # Task runtime, permission checks, cost/quality routing, verification gate
├── workbenches/
│   ├── assistant/      # Copilot workbench (built-in): drafts, outbox, standing grants, automations
│   ├── coding/         # Coding workbench: Git worktrees, diffs, patch bundles, test runners
│   ├── research/       # Research workbench: studies, PDF citations, claims, notebooks, synthesis
│   └── quant/          # Quant workbench: Alpha Studio, offline backtests, tearsheets, risk audits
├── sdk/
│   ├── protocol/       # Transport-neutral JSON-RPC envelopes & event schemas
│   └── client-rust/    # Async Rust client SDK
├── apps/
│   ├── daemon/         # custos-daemon: local API server & runtime composition root
│   ├── cli/            # custos CLI binary
│   ├── cloud/          # Optional cloud relay & sync services
│   ├── mobile/         # Custos Mobile 2.0 companion (QR pairing, remote approvals, Files/Git/Terminal)
│   ├── website/        # Multilingual product showcase website (vi/en/de/zh)
│   └── desktop/
│       ├── native/     # Tauri v2 native host
│       └── ui/         # React 19, TypeScript, Tailwind CSS v4, Vite desktop UI
├── tests/
│   ├── contract/       # Wire schema & migration resilience tests
│   ├── e2e/            # End-to-end governed execution & verification suites
│   ├── desktop/        # canvas-smoke.mjs deterministic UI & architecture checks
│   └── testkit/        # Shared deterministic test fixtures
└── xtask/              # Automated crate-layering & <= 600 LOC checks
```

---

## 2. Engineering Guide Index

| Document | Purpose |
| :--- | :--- |
| [`cli-sdk-and-mcp-guide.md`](cli-sdk-and-mcp-guide.md) | Headless `custos` CLI, `custos-sdk`, RPC wire contracts (`MethodSpec` / `MobileScopePolicy`), CLI agents, and MCP server setup. |
| [`showcase-media-and-clip-playbook.md`](showcase-media-and-clip-playbook.md) | Real-UI product showcase clip matrix, recording choreography, and H.264/WebP encoding workflow. |
| [`engineering-standards.md`](engineering-standards.md) | Core coding rules, supply-chain checks, secret redaction, and observability standards. |
| [`testing-and-verification.md`](testing-and-verification.md) | Test pyramid, crash recovery matrix, and verification gates. |
| [`desktop-ui-verification.md`](desktop-ui-verification.md) | Desktop UI build checks, canvas smoke suite, and real-data (no mock output) rules. |
| [`codebase-architecture.md`](codebase-architecture.md) | Physical file and module inventory across workspace crates. |
| [`runtime-composition-baseline.md`](runtime-composition-baseline.md) | Daemon startup dependency injection and bootstrap phases. |
| [`api-surface-baseline.md`](api-surface-baseline.md) | Complete JSON-RPC endpoint surface (`v1.*`) and storage bindings. |
| [`workbench-control-inventory-panels.md`](workbench-control-inventory-panels.md) | UI control and inspector panel inventory across workbenches. |
| [`optional-features-status.md`](optional-features-status.md) | Status of optional crates, feature flags, and external adapters. |
| [`test-baseline.md`](test-baseline.md) | Recorded test baseline and suite expectations. |
| [`upstream-source-map.md`](upstream-source-map.md) | Provenance map of adopted open-source patterns. |

---

## 3. Mandatory Verification Commands

```bash
# 1. Crate layering & <= 600 LOC file size check
cargo xtask check-boundaries

# 2. Desktop UI TypeScript + Vite build & Canvas Smoke Suite
npm --prefix apps/desktop/ui run build
node tests/desktop/canvas-smoke.mjs

# 3. Rust workspace compilation & daemon tests
cargo test -p custos-daemon
```
