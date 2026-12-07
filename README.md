<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/banner-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/banner.png">
  <img alt="Custos — Supervised Agent Development Environment" src="docs/assets/banner.png" width="100%">
</picture>

<br />

[![Rust](https://img.shields.io/badge/Core-Rust%202021-orange?style=flat-square&logo=rust)](Cargo.toml)
[![Desktop](https://img.shields.io/badge/Studio-Tauri%20v2%20%2B%20React%2019-3b82f6?style=flat-square&logo=react)](apps/desktop/ui/package.json)
[![Storage](https://img.shields.io/badge/State-SQLite%20WAL%20%2B%20CAS-10b981?style=flat-square&logo=sqlite)](platform/storage)
[![Architecture](https://img.shields.io/badge/SADE-Ring%200%E2%80%932%20Boundary%20Gated-8b5cf6?style=flat-square)](docs/architecture/README.md)

**[EN](README.md)** · [VI](docs/i18n/README.vi.md) · [DE](docs/i18n/README.de.md) · [ZH](docs/i18n/README.zh.md) · [JA](docs/i18n/README.ja.md) · [KO](docs/i18n/README.ko.md) · [ES](docs/i18n/README.es.md)

[Pillars](#three-non-negotiable-pillars) · [Workbenches](#spatial-product-model-3-rooms--4-on-demand-workbenches) · [Team (Boss & Bots)](#two-tier-autonomous-team-boss--bots) · [Architecture](#system-architecture) · [Quick Start](#quick-start--quality-gates) · [Docs](#documentation-hub)

</div>

---

> **Supervised Agent Development Environment (SADE) — Local-First, Evidence-Bound, Human-Governed.**

**Custos** is a local-first desktop studio and Rust daemon runtime for supervised AI work across personal operations, software engineering, scientific research, and quantitative analysis. Instead of an ephemeral chat wrapper or an opaque multi-agent loop, Custos enforces durable single-writer SQLite WAL state, two-phase capability mediation, isolated Git worktrees, and objective empirical evidence before any task can be marked complete.

---

## Three Non-Negotiable Pillars

| Pillar | Principle | Architectural Guarantee |
| :--- | :--- | :--- |
| **P1 — Task First-Class** | Tasks outlive sessions, tabs, and crashes | Single-writer SQLite WAL persistence, deterministic crash recovery, and an idempotent Command Ledger. |
| **P2 — Proposal ≠ Decision ≠ Effect** | AI proposes; Kernel permits; Gateway executes | Untrusted models emit `ActionIntent`; Kernel mints single-use `ExecutionPermit`; OS Sandbox / Outbox executes. |
| **P3 — Evidence-Backed Completion** | No completion without empirical proof | Acceptance criteria pass only with verified artifacts (test traces, diffs, citation audits, backtest checks). |

---

## Spatial Product Model: 3 Rooms × 4 On-Demand Workbenches

Custos separates **doing work**, **delegating to your AI team**, and **observing runs** into three calm spatial rooms:

- **Work (`/studio`)** — Direct maker canvas hosting four modular, on-demand Workbenches in canonical order (`Copilot` built-in; `Coding`, `Research`, and `Quant` installable on demand).
- **Team (`/bots`)** — Two-tier autonomous coordination (`Boss` + on-demand `Bots` + opt-in `Rooms`) strictly scoped to **installed Workbenches**.
- **Supervision (`/dashboard`)** — Read-only operational ledger, run timelines, evidence bundles, and audit receipts across every workbench.

<div align="center">

<img alt="Custos 4 On-Demand Workbenches: Copilot, Coding, Research, Quant" src="docs/assets/demo-studio.gif" width="100%">

</div>

| Workbench | Crate | Mode | Core Capabilities |
| :--- | :--- | :--- | :--- |
| **Copilot** | `workbenches/assistant` | Built-in | Personal triage, drafts, outbox approval queue, standing grants, and scheduled automations. |
| **Coding** | `workbenches/coding` | Installable | Isolated Git worktrees, file/diff staging, embedded PTY terminals, test verification, and AST navigation. |
| **Research** | `workbenches/research` | Installable | Multi-study workspace, literature & citation verification, notebooks, and reproducible experiments. |
| **Quant** | `workbenches/quant` | Installable | Alpha studio, air-gapped backtesting (`network_restricted = true`), tearsheets, and risk audits. |

---

## Two-Tier Autonomous Team (`Boss` + `Bots`)

Custos keeps autonomous delegation predictable, auditable, and strictly bounded to the capabilities you have installed:

<div align="center">

<img alt="Custos Team Architecture: Human Supervisor, Singleton Boss, On-Demand Bots, Opt-In Rooms" src="docs/assets/demo-team.gif" width="100%">

</div>

- **Singleton `Boss`** — Seeded automatically on boot. Plans cross-workbench objectives, delegates scoped subtasks to active Bots, and rolls up approval requests to the human supervisor.
- **On-Demand `Bots`** — Created from installed-workbench templates only. Each Bot is bound to exactly one Workbench with isolated persistent memory (`persona:<bot_id>`).
- **Opt-In `Rooms`** — Progressive-disclosure multi-bot threads with explicit `@mention` handoffs capped at **`max 3 hops`** to prevent runaway loops.

---

## System Architecture

```mermaid
flowchart TD
    UI["Desktop Studio (Tauri v2 · React 19 · Tailwind v4)<br/>Work (/studio) · Team (/bots) · Supervision (/dashboard)"] --> API["Local HTTP · SSE · JSON-RPC · MCP"]
    API --> Daemon["custos-daemon (Sole Composition Root)"]
    Daemon --> Eng["platform/engine (Ring 2)<br/>Task Kernel · Authority Gate · Evidence Gate · OI"]
    Daemon --> Int["platform/integrations (Ring 1)<br/>LLM/ACP · OS Sandboxes · PTY · Git Worktrees"]
    Daemon --> Sto["platform/storage (Ring 1)<br/>Single-Writer SQLite WAL · CAS · Scoped Memory"]
    Daemon --> WB["workbenches/*<br/>Copilot · Coding · Research · Quant"]
    Eng --> C["platform/contracts (Ring 0 · Zero I/O · ActionIntent · ExecutionPermit · Evidence)"]
    Int --> C
    Sto --> C
    WB --> C
```

### Monorepo Layout

```text
Custos/
├── platform/        # Ring 0–2 Core: contracts (zero I/O), storage (SQLite WAL), integrations, engine
├── workbenches/     # Vertical Domain Packs: assistant (Copilot), coding, research, quant
├── sdk/             # Transport-neutral JSON-RPC protocol & Rust client
├── apps/
│   ├── daemon/      # custos-daemon: sole composition root & Local HTTP/SSE API server
│   ├── cli/         # custos CLI
│   ├── cloud/       # Optional cloud relay & sync services
│   └── desktop/     # Tauri v2 native host (native/) + React 19 / Vite / Tailwind v4 UI (ui/)
├── tests/           # contract, e2e, desktop canvas-smoke (86 checks), testkit
├── xtask/           # Automated boundary, layering & <= 600 LOC quality gates
└── docs/            # Canonical SADE architecture, development & technical reference docs
```

---

## Quick Start & Quality Gates

### Prerequisites

- **Rust** (stable toolchain) & **Node.js 20+**

### Run Locally

```bash
# 1. Start the local-first daemon (default http://127.0.0.1:3000)
cargo run -p custos-daemon

# 2. Start the Desktop Studio UI (default http://localhost:1420)
npm --prefix apps/desktop/ui install
npm --prefix apps/desktop/ui run dev
```

### Verification & Quality Gates

```bash
# Architecture boundaries, Ring 0–2 layering & <= 600 LOC ceiling
cargo xtask check-boundaries

# Desktop UI production bundle & 86-check Canvas Smoke Suite
npm --prefix apps/desktop/ui run build
node tests/desktop/canvas-smoke.mjs

# Rust daemon & domain tests
cargo test -p custos-daemon
```

---

## Documentation Hub

| Document | Description |
| :--- | :--- |
| **[Documentation Overview](docs/README.md)** | Master index across Architecture, Development, and Reference suites. |
| **[Architecture Specifications](docs/architecture/README.md)** | Core invariants, Kernel, Authority Gate, OI, Boss & Bots, Chat Intelligence UI, and Desktop Interaction Map. |
| **[Developer Hub](docs/development/README.md)** | Monorepo layout, engineering standards, testing strategy, and verification baselines. |
| **[Technical Reference](docs/reference/README.md)** | System invariants (`INV-01..INV-14`), naming conventions, schema mappings, and glossary. |
| **[Master Specification (SSOT)](Custos.md)** | Exhaustive formal system specification for Custos SADE. |
