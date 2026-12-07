<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/banner-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="../assets/banner.png">
  <img alt="Custos — Supervised Agent Development Environment" src="../assets/banner.png" width="100%">
</picture>

<br />

[![Rust](https://img.shields.io/badge/Core-Rust%202021-orange?style=flat-square&logo=rust)](../../Cargo.toml)
[![Desktop](https://img.shields.io/badge/Studio-Tauri%20v2%20%2B%20React%2019-3b82f6?style=flat-square&logo=react)](../../apps/desktop/ui/package.json)
[![Storage](https://img.shields.io/badge/State-SQLite%20WAL%20%2B%20CAS-10b981?style=flat-square&logo=sqlite)](../../platform/storage)
[![Architecture](https://img.shields.io/badge/SADE-Ring%200%E2%80%932%20Boundary%20Gated-8b5cf6?style=flat-square)](../architecture/README.md)

[EN](../../README.md) · [VI](README.vi.md) · **[DE](README.de.md)** · [ZH](README.zh.md) · [JA](README.ja.md) · [KO](README.ko.md) · [ES](README.es.md)

</div>

---

> **Supervised Agent Development Environment (SADE) — Local-First, Evidenzbasiert, Vom Menschen gesteuert.**

**Custos** ist ein Local-First-Desktop-Studio und Rust-Daemon-Runtime für überwachte KI-Arbeit in den Bereichen persönliche Organisation, Softwareentwicklung, wissenschaftliche Forschung und quantitative Analyse. Statt eines flüchtigen Chat-Wrappers erzwingt Custos persistente Single-Writer-SQLite-WAL-Zustände, zweiphasige Fähigkeitsvermittlung, isolierte Git-Worktrees und objektive empirische Nachweise vor jedem Aufgabenabschluss.

---

## Drei Unverhandelbare Säulen

| Säule | Prinzip | Architektonische Garantie |
| :--- | :--- | :--- |
| **P1 — Task First-Class** | Aufgaben überdauern Sitzungen, Tabs und Abstürze | Single-Writer-SQLite-WAL-Persistenz, deterministische Absturzwiederherstellung und idempotentes Command Ledger. |
| **P2 — Vorschlag ≠ Entscheidung ≠ Wirkung** | KI schlägt vor; Kernel genehmigt; Gateway führt aus | Modelle erzeugen `ActionIntent`; Kernel signiert einmalige `ExecutionPermit`; OS-Sandbox / Outbox führt aus. |
| **P3 — Evidenzbasierter Abschluss** | Kein Abschluss ohne empirischen Nachweis | Akzeptanzkriterien gelten erst mit verifizierten Artefakten (Test-Traces, Diffs, Zitationsprüfungen, Backtests). |

---

## Räumliches Produktmodell: 3 Räume × 4 On-Demand-Workbenches

- **Work (`/studio`)** — Direkter Arbeitsbereich für vier modulare Workbenches (`Copilot` integriert; `Coding`, `Research`, `Quant` bei Bedarf installierbar).
- **Team (`/bots`)** — Zweistufige autonome Koordination (`Boss` + On-Demand-`Bots` + optionale `Rooms`) strikt begrenzt auf **installierte Workbenches**.
- **Supervision (`/dashboard`)** — Schreibgeschütztes Betriebsprotokoll, Laufzeitleisten, Evidenzpakete und Audit-Belege.

<div align="center">

<img alt="Custos 4 On-Demand-Workbenches: Copilot, Coding, Research, Quant" src="../assets/demo-studio.gif" width="100%">

</div>

---

## Zweistufiges Autonomes Team (`Boss` + `Bots`)

<div align="center">

<img alt="Custos Team-Architektur: Mensch, Boss, On-Demand-Bots, Rooms" src="../assets/demo-team.gif" width="100%">

</div>

- **Singleton `Boss`** — Beim Start automatisch initialisiert. Plant workbench-übergreifende Ziele, delegiert abgegrenzte Teilaufgaben an aktive Bots und bündelt Freigaben für den Menschen.
- **On-Demand-`Bots`** — Nur aus Vorlagen installierter Workbenches erstellt. Jeder Bot ist an genau eine Workbench mit isoliertem Speicher (`persona:<bot_id>`) gebunden.
- **Optionale `Rooms`** — Gruppen-Threads für mehrere Bots mit expliziten `@mention`-Übergaben, hart begrenzt auf **`max 3 hops`**.

---

## Systemarchitektur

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

## Schnellstart & Qualitäts-Gates

```bash
# 1. Local-First-Daemon starten (Standard: http://127.0.0.1:3000)
cargo run -p custos-daemon

# 2. Desktop-Studio-UI starten (Standard: http://localhost:1420)
npm --prefix apps/desktop/ui install
npm --prefix apps/desktop/ui run dev

# 3. Architekturgrenzen, UI-Build & 86-Check Canvas-Smoke-Suite prüfen
cargo xtask check-boundaries
npm --prefix apps/desktop/ui run build
node tests/desktop/canvas-smoke.mjs
```

---

## Dokumentationszentrum

- **[Dokumentationsübersicht](../README.md)** — Hauptindex für Architektur, Entwicklung und Referenz.
- **[Architekturspezifikationen](../architecture/README.md)** — Kernel, Authority Gate, OI, Boss & Bots, Chat Intelligence UI und Desktop Interaction Map.
- **[Entwicklerhandbuch](../development/README.md)** — Monorepo-Struktur, Engineering-Standards und Test-Baselines.
- **[Technische Referenz](../reference/README.md)** — Systeminvarianten (`INV-01..INV-14`), Namenskonventionen und Glossar.
- **[Gesamtspezifikation (SSOT)](../../Custos.md)** — Formale Master-Spezifikation von Custos SADE.
