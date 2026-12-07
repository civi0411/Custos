<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/banner-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="../assets/banner.png">
  <img alt="Custos — Entorno de Desarrollo de Agentes Supervisados (SADE)" src="../assets/banner.png" width="100%">
</picture>

<br />

[![Rust](https://img.shields.io/badge/Core-Rust%202021-orange?style=flat-square&logo=rust)](../../Cargo.toml)
[![Desktop](https://img.shields.io/badge/Studio-Tauri%20v2%20%2B%20React%2019-3b82f6?style=flat-square&logo=react)](../../apps/desktop/ui/package.json)
[![Storage](https://img.shields.io/badge/State-SQLite%20WAL%20%2B%20CAS-10b981?style=flat-square&logo=sqlite)](../../platform/storage)
[![Architecture](https://img.shields.io/badge/SADE-Ring%200%E2%80%932%20Boundary%20Gated-8b5cf6?style=flat-square)](../architecture/README.md)

[EN](../../README.md) · [VI](README.vi.md) · [DE](README.de.md) · [ZH](README.zh.md) · [JA](README.ja.md) · [KO](README.ko.md) · **[ES](README.es.md)**

</div>

---

> **Entorno de Desarrollo de Agentes Supervisados (SADE) — Prioridad Local, Basado en Evidencia, Gobernado por Humanos.**

**Custos** es un estudio de escritorio y daemon en Rust con arquitectura local-first para trabajo de IA supervisado en operaciones personales, ingeniería de software, investigación científica y análisis cuantitativo. En lugar de un envoltorio de chat efímero, Custos impone persistencia SQLite WAL de escritor único, mediación de capacidades en dos fases, Git worktrees aislados y evidencia empírica objetiva antes de marcar cualquier tarea como completada.

---

## Tres Pilares Innegociables

| Pilar | Principio | Garantía Arquitectónica |
| :--- | :--- | :--- |
| **P1 — Tareas de Primera Clase** | Las tareas sobreviven a sesiones, pestañas y fallos | Persistencia SQLite WAL de escritor único, recuperación determinista y Command Ledger idempotente. |
| **P2 — Propuesta ≠ Decisión ≠ Efecto** | La IA propone; el Kernel autoriza; la Pasarela ejecuta | Los modelos emiten `ActionIntent`; el Kernel firma `ExecutionPermit` de un solo uso; el Sandbox / Outbox ejecuta. |
| **P3 — Cierre Basado en Evidencia** | Sin finalización sin prueba empírica | Los criterios de aceptación solo pasan con artefactos verificados (pruebas, diffs, auditorías de citas, backtests). |

---

## Modelo Espacial: 3 Salas × 4 Workbenches Bajo Demanda

- **Work (`/studio`)** — Lienzo directo que aloja cuatro Workbenches modulares en orden canónico (`Copilot` integrado; `Coding`, `Research` y `Quant` instalables bajo demanda).
- **Team (`/bots`)** — Coordinación autónoma en dos niveles (`Boss` + `Bots` bajo demanda + `Rooms` opcionales) estrictamente acotada a los **Workbenches instalados**.
- **Supervision (`/dashboard`)** — Registro operativo de solo lectura, líneas de tiempo, paquetes de evidencia y recibos de auditoría.

<div align="center">

<img alt="4 Workbenches de Custos: Copilot, Coding, Research, Quant" src="../assets/demo-studio.gif" width="100%">

</div>

---

## Equipo Autónomo en Dos Niveles (`Boss` + `Bots`)

<div align="center">

<img alt="Arquitectura de Equipo Custos: Humano, Boss, Bots bajo demanda y Rooms" src="../assets/demo-team.gif" width="100%">

</div>

- **`Boss` (Coordinador Único)** — Inicializado automáticamente al arrancar. Planifica objetivos entre workbenches, delega subtareas acotadas a Bots activos y consolida las aprobaciones humanas.
- **`Bots` Bajo Demanda** — Creados únicamente desde plantillas de Workbenches instalados. Cada Bot se vincula a un solo Workbench con memoria aislada (`persona:<bot_id>`).
- **`Rooms` Opcionales** — Hilos grupales multi-bot con traspasos explícitos `@mention` limitados a **`máximo 3 saltos`**.

---

## Arquitectura del Sistema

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

## Inicio Rápido y Puertas de Calidad

```bash
# 1. Iniciar el daemon local-first (por defecto http://127.0.0.1:3000)
cargo run -p custos-daemon

# 2. Iniciar la interfaz Desktop Studio (por defecto http://localhost:1420)
npm --prefix apps/desktop/ui install
npm --prefix apps/desktop/ui run dev

# 3. Verificar límites de arquitectura, compilar UI y ejecutar 86 pruebas smoke
cargo xtask check-boundaries
npm --prefix apps/desktop/ui run build
node tests/desktop/canvas-smoke.mjs
```

---

## Centro de Documentación

- **[Resumen de Documentación](../README.md)** — Índice maestro de Arquitectura, Desarrollo y Referencia.
- **[Especificaciones de Arquitectura](../architecture/README.md)** — Kernel, Authority Gate, OI, Boss & Bots, Chat Intelligence UI y Mapa de Interacción.
- **[Guía de Desarrollo](../development/README.md)** — Estructura del monorepo, estándares de ingeniería y líneas base de pruebas.
- **[Referencia Técnica](../reference/README.md)** — Invariantes del sistema (`INV-01..INV-14`), convenciones de nombres y glosario.
- **[Especificación Maestra (SSOT)](../../Custos.md)** — Especificación formal completa de Custos SADE.
