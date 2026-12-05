# Custos Documentation Hub (SADE)

> **System Classification:** Supervised Agent Development Environment (SADE)  
> **Master Specification (SSOT):** [`../Custos.md`](../Custos.md)  
> **Vietnamese Mirror:** [`i18n/README.vi.md`](i18n/README.vi.md)

Custos is a **local-first, evidence-bound, human-governed** runtime and desktop studio for autonomous agents. This hub organizes the living documentation into three focused suites:

| Suite | Purpose | Entrypoint |
| :--- | :--- | :--- |
| **Architecture** | Normative system design across 10 themes (Kernel, Authority, OI, Storage, Compute, 4 Workbenches, Team/Bots, Desktop UI) | [`architecture/README.md`](architecture/README.md) |
| **Development** | Monorepo layout, engineering standards, verification gates, and API/test baselines | [`development/README.md`](development/README.md) |
| **Reference** | Concise lookup tables: `INV-01..INV-14`, naming rules, schema mappings, glossary, output bounds | [`reference/README.md`](reference/README.md) |

---

## System Overview

```mermaid
flowchart TD
    UI["Desktop UI (React 19 / Tauri v2)\nWork · Team · Supervision"] --> Proto["Local API (JSON-RPC / SSE) · MCP"]
    Proto --> Daemon["custos-daemon (Composition Root)"]
    Daemon --> Engine["platform/engine\nTask Kernel · Authority Gate · OI · Evidence"]
    Daemon --> Integ["platform/integrations\nProviders · Sandboxes · PTY · Compute Relay"]
    Daemon --> Store["platform/storage\nSingle-Writer SQLite WAL & CAS"]
    Daemon --> WB["workbenches/\nCopilot · Coding · Research · Quant"]
    Engine --> Contracts["platform/contracts (Ring 0 · Zero I/O)"]
    Integ --> Contracts
    Store --> Contracts
    WB --> Contracts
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
