<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/banner-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="assets/banner.png">
  <img alt="Custos Documentation Hub" src="assets/banner.png" width="100%">
</picture>

</div>

# Custos Documentation Hub (SADE)

> **System Classification:** Supervised Agent Development Environment (SADE)  
> **Master Specification (SSOT):** [`../Custos.md`](../Custos.md)  
> **Vietnamese README:** [`i18n/README.vi.md`](i18n/README.vi.md)

Custos is a **local-first, evidence-bound, human-governed** runtime and desktop studio for autonomous agents. This hub organizes all living documentation into three focused suites:

| Suite | Purpose | Entrypoint |
| :--- | :--- | :--- |
| **Architecture** | Normative system design across 10 themes (Kernel, Authority, OI, Storage, Compute, 4 Workbenches, Team/Bots, Desktop UI) | [`architecture/README.md`](architecture/README.md) |
| **Development** | Monorepo layout, engineering standards, verification gates, and API/test baselines | [`development/README.md`](development/README.md) |
| **Reference** | Concise lookup tables: `INV-01..INV-14`, naming rules, schema mappings, glossary, output bounds | [`reference/README.md`](reference/README.md) |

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

---

## Key Living Documents (Start Here)

- **Product & Desktop UX:**
  - [`architecture/desktop-core-interaction-map.md`](architecture/desktop-core-interaction-map.md) — 3 Rooms (`Work · Team · Supervision`), TopBar, 4-Tier Left Sidebar, and 4-level Workspace Lifecycle.
  - [`architecture/boss-and-bots-architecture.md`](architecture/boss-and-bots-architecture.md) — 2-tier `Boss` + on-demand `Bots` + opt-in `Rooms` scoped to installed Workbenches.
  - [`architecture/chat-intelligence-ui.md`](architecture/chat-intelligence-ui.md) — Structured turns, approvals, inline surfaces, and run inspection.
  - [`architecture/workbench-lenses.md`](architecture/workbench-lenses.md) — Modular Workbench contributions (`Copilot · Coding · Research · Quant`).
- **Core Kernel & Governance:**
  - [`architecture/kernel-and-task-lifecycle.md`](architecture/kernel-and-task-lifecycle.md) & [`architecture/run-lifecycle.md`](architecture/run-lifecycle.md)
  - [`architecture/authority-and-capability-gateway.md`](architecture/authority-and-capability-gateway.md) & [`architecture/security-and-threat-defense.md`](architecture/security-and-threat-defense.md)
  - [`architecture/evidence-and-completion-gate.md`](architecture/evidence-and-completion-gate.md) & [`architecture/measured-orchestration-intelligence.md`](architecture/measured-orchestration-intelligence.md)
- **Engineering & Verification:**
  - [`development/engineering-standards.md`](development/engineering-standards.md) & [`development/testing-and-verification.md`](development/testing-and-verification.md)
  - [`reference/system-invariants.md`](reference/system-invariants.md) & [`reference/glossary.md`](reference/glossary.md)
