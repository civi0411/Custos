<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/banner-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/banner.png">
  <img alt="Custos" src="docs/assets/banner.png" width="100%">
</picture>

[ EN ](README.md) · [ VI ](docs/i18n/README.vi.md) · [ DE ](docs/i18n/README.de.md) · [ ZH ](docs/i18n/README.zh.md) · [ JA ](docs/i18n/README.ja.md) · [ KO ](docs/i18n/README.ko.md) · [ ES ](docs/i18n/README.es.md)

</div>

> **Supervised Agent Development Environment (SADE) — Local-First, Evidence-Bound, Human-Governed.**

Custos is a local-first desktop and daemon runtime for supervised AI work across personal operations, software engineering, scientific research, and quantitative analysis. Instead of acting as an ephemeral chat wrapper or opaque multi-agent loop, Custos enforces durable SQLite WAL persistence, two-phase capability mediation, isolated Git worktrees, and objective empirical evidence before any task is marked complete.

---

## Three Non-Negotiable Pillars

| Pillar | Principle | Architectural Guarantee |
| :--- | :--- | :--- |
| **P1 — Task First-Class** | Tasks outlive sessions, tabs, and restarts | Single-writer SQLite WAL persistence, deterministic crash recovery, and idempotent Command Ledger. |
| **P2 — Proposal ≠ Decision ≠ Effect** | AI proposes; Kernel permits; Gateway executes | Untrusted models emit `ActionIntent`; Kernel signs single-use `ExecutionPermit`; OS Sandbox/Outbox executes. |
| **P3 — Evidence-Backed Completion** | No completion without empirical proof | Acceptance criteria pass only with verified artifacts (test traces, diffs, citation audits, backtest checks). |

---

## Spatial Product Model: 3 Rooms × 4 On-Demand Workbenches

Custos separates **doing work**, **delegating to your AI team**, and **observing runs** into three calm spatial rooms:

1. **Work (`/studio`)** — Direct maker canvas hosting four modular, on-demand Workbenches in canonical order:
   - **Copilot** (`workbenches/assistant`, built-in) — Personal triage, drafts, outbox approval queue, standing grants, and automations.
   - **Coding** (`workbenches/coding`, installable) — Git worktree isolation, file/diff staging, terminals, test verification, and AST navigation.
   - **Research** (`workbenches/research`, installable) — Multi-study workspace, literature & citation verification, notebooks, and reproducible experiments.
   - **Quant** (`workbenches/quant`, installable) — Alpha studio, air-gapped backtesting (`network_restricted = true`), tearsheets, and risk audits.
2. **Team (`/bots`)** — Two-tier autonomous coordination scoped strictly to **installed Workbenches**:
   - **Boss** (singleton coordinator) — Cross-workbench planner that delegates across active Workbenches and rolls up approvals.
   - **Bots** (on-demand specialists) — Created from installed-workbench templates, bound to one workbench with isolated memory (`persona:<id>`).
   - **Rooms** (opt-in group threads) — Progressive-disclosure multi-bot rooms with bounded `@mention` handoffs (`max 3 hops`).
3. **Supervision (`/dashboard`)** — Read-only operational ledger, run history, and audit receipts across all workbenches.

---

## Monorepo Architecture

```text
Custos/
├── platform/        # Ring 0–2 Core: contracts (zero I/O), storage (SQLite WAL), integrations, engine
├── workbenches/     # Vertical Domain Packs: assistant, coding, research, quant
├── sdk/             # Transport-neutral JSON-RPC protocol & Rust client
├── apps/
│   ├── daemon/      # custos-daemon: sole composition root & Local API server
│   ├── cli/         # custos CLI
│   ├── cloud/       # Optional cloud relay & sync services
│   └── desktop/     # Tauri v2 native host (native/) + React 19 / Vite / Tailwind v4 UI (ui/)
├── tests/           # contract, e2e, desktop canvas-smoke, testkit
├── xtask/           # Automated boundary, layering & <= 600 LOC quality gates
└── docs/            # Canonical SADE architecture, development & reference docs
```

---

## Quick Start & Quality Gates

```bash
# 1. Verify architecture boundaries, layering & <= 600 LOC ceiling
cargo xtask check-boundaries

# 2. Build & verify Desktop UI + Canvas Smoke Suite
npm --prefix apps/desktop/ui run build
node tests/desktop/canvas-smoke.mjs

# 3. Run Rust workspace tests
cargo test -p custos-daemon
```

---

## Documentation Hub

- **[Documentation Overview](docs/README.md)** — Master index across all architectural themes.
- **[Architecture Specifications](docs/architecture/README.md)** — Core invariants, Boss & Bots, Workbenches, OI, and Desktop interaction map.
- **[Developer Hub](docs/development/README.md)** — Monorepo layout, testing standards, and verification baselines.
- **[Technical Reference](docs/reference/README.md)** — System invariants (`INV-01..INV-14`), naming conventions, schemas, and glossary.
- **[Master Specification (SSOT)](Custos.md)** — Exhaustive formal system specification.
