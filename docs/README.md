<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/banner-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="assets/banner.png">
  <img alt="Custos Documentation Hub" src="assets/banner.png" width="100%">
</picture>

</div>

# Custos Documentation Hub

> **Master Technical Specification:** [`../Custos.md`](../Custos.md)  
> **Localized READMEs:** [`i18n/README.vi.md`](i18n/README.vi.md) · [`i18n/README.de.md`](i18n/README.de.md) · [`i18n/README.zh.md`](i18n/README.zh.md) · [`i18n/README.ja.md`](i18n/README.ja.md) · [`i18n/README.ko.md`](i18n/README.ko.md) · [`i18n/README.es.md`](i18n/README.es.md)

Custos is a **local-first, verification-backed, human-approved** desktop studio, mobile companion, and runtime for AI agents. This hub organizes all documentation into three clear sections:

| Section | What It Covers | Entrypoint |
| :--- | :--- | :--- |
| **Architecture** | System design across 10 core areas (Task Runtime, Permissions, Orchestration, Storage, Compute, 4 Workbenches, Fixed Boss + Custom Bots, Desktop & Mobile UI) | [`architecture/README.md`](architecture/README.md) |
| **Development** | Monorepo structure, coding standards, test & build verification commands, CLI/SDK/MCP guides, and API baselines | [`development/README.md`](development/README.md) |
| **Reference** | Lookup tables for system invariants (`INV-01..INV-14`), naming rules, wire schemas, glossary, and output limits | [`reference/README.md`](reference/README.md) |

---

## High-Level System Architecture

```mermaid
flowchart TD
    UI["Desktop Studio & Mobile 2.0 (Tauri v2 · React 19 · Tailwind v4)<br/>Work (/studio) · Team (/bots) · Supervision (/dashboard)"] --> API["Local HTTP · SSE · JSON-RPC · MCP"]
    API --> Daemon["custos-daemon (Local Server & Composition Root)"]
    Daemon --> Eng["platform/engine (Core Engine)<br/>Task Runtime · Permission Gate · Verification Gate · Routing"]
    Daemon --> Int["platform/integrations (Adapters)<br/>AI Providers · OS Sandboxes · Terminal · Git Worktrees"]
    Daemon --> Sto["platform/storage (Persistence)<br/>Single-Writer SQLite · Content Store · Local Memory"]
    Daemon --> WB["workbenches/*<br/>Copilot · Coding · Research · Quant"]
    Eng --> C["platform/contracts (Pure Core Types · No I/O)"]
    Int --> C
    Sto --> C
    WB --> C
```

---

## Start Here

- **Product, Surfaces & Team Model:**
  - [`architecture/ecosystem-overview-and-surfaces.md`](architecture/ecosystem-overview-and-surfaces.md) — Complete overview across 18 Rust crates, 3 Rooms x 4 Workbenches, Fixed Boss + Custom Bots, and connected apps.
  - [`architecture/desktop-core-interaction-map.md`](architecture/desktop-core-interaction-map.md) — 3 Rooms (`Work · Team · Supervision`), TopBar, Left Sidebar, and Workspace Lifecycle.
  - [`architecture/boss-and-bots-architecture.md`](architecture/boss-and-bots-architecture.md) — 1 fixed `Boss` coordinator + unlimited custom `Specialist Bots` + bounded 3-turn group `Rooms`.
  - [`architecture/chat-intelligence-ui.md`](architecture/chat-intelligence-ui.md) — Structured turns, approval cards, inline panels, and run inspection.
  - [`architecture/workbench-lenses.md`](architecture/workbench-lenses.md) & [`architecture/ecosystem-marketplace-and-distribution.md`](architecture/ecosystem-marketplace-and-distribution.md) — On-demand Workbenches, add-on lifecycle, and safe distribution.
- **Runtime Safety, Verification & Efficiency:**
  - [`architecture/kernel-and-task-lifecycle.md`](architecture/kernel-and-task-lifecycle.md) & [`architecture/run-lifecycle.md`](architecture/run-lifecycle.md)
  - [`architecture/authority-and-capability-gateway.md`](architecture/authority-and-capability-gateway.md) & [`architecture/security-and-threat-defense.md`](architecture/security-and-threat-defense.md)
  - [`architecture/evidence-and-completion-gate.md`](architecture/evidence-and-completion-gate.md) & [`architecture/measured-orchestration-intelligence.md`](architecture/measured-orchestration-intelligence.md)
  - [`architecture/runtime-efficiency-and-hibernation.md`](architecture/runtime-efficiency-and-hibernation.md) — Zero-idle snapshots, repository map caching, progressive MCP tool search, and automatic process hibernation.
- **Engineering, CLI/SDK & Reference:**
  - [`development/cli-sdk-and-mcp-guide.md`](development/cli-sdk-and-mcp-guide.md) & [`development/showcase-media-and-clip-playbook.md`](development/showcase-media-and-clip-playbook.md)
  - [`development/engineering-standards.md`](development/engineering-standards.md) & [`development/testing-and-verification.md`](development/testing-and-verification.md)
  - [`reference/system-invariants.md`](reference/system-invariants.md) & [`reference/glossary.md`](reference/glossary.md)
