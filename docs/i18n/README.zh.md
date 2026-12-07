<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/banner-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="../assets/banner.png">
  <img alt="Custos — 受监管的智能体开发环境 (SADE)" src="../assets/banner.png" width="100%">
</picture>

<br />

[![Rust](https://img.shields.io/badge/Core-Rust%202021-orange?style=flat-square&logo=rust)](../../Cargo.toml)
[![Desktop](https://img.shields.io/badge/Studio-Tauri%20v2%20%2B%20React%2019-3b82f6?style=flat-square&logo=react)](../../apps/desktop/ui/package.json)
[![Storage](https://img.shields.io/badge/State-SQLite%20WAL%20%2B%20CAS-10b981?style=flat-square&logo=sqlite)](../../platform/storage)
[![Architecture](https://img.shields.io/badge/SADE-Ring%200%E2%80%932%20Boundary%20Gated-8b5cf6?style=flat-square)](../architecture/README.md)

[EN](../../README.md) · [VI](README.vi.md) · [DE](README.de.md) · **[ZH](README.zh.md)** · [JA](README.ja.md) · [KO](README.ko.md) · [ES](README.es.md)

</div>

---

> **受监管的智能体开发环境 (SADE) — 本地优先、实证约束、人类主导。**

**Custos** 是一个基于 Rust 守护进程与本地桌面工作室构建的受监管 AI 运行环境，覆盖个人事务、软件工程、科学研究与量化分析四大领域。它并非临时聊天外壳或黑盒多智能体循环，而是通过单写入者 SQLite WAL 持久化、两阶段权限仲裁、隔离 Git Worktree 与客观实证验收，确保每一项任务都可审计、可恢复、可验证。

---

## 三大不可妥协支柱

| 支柱 | 原则 | 架构保障 |
| :--- | :--- | :--- |
| **P1 — 任务一等公民** | 任务生命周期超越会话、标签页与崩溃 | 单写入者 SQLite WAL 持久化、确定性崩溃恢复与幂等 Command Ledger。 |
| **P2 — 提议 ≠ 决策 ≠ 生效** | AI 提议；内核授权；网关执行 | 不可信模型发出 `ActionIntent`；内核签发一次性 `ExecutionPermit`；OS 沙箱 / Outbox 执行。 |
| **P3 — 实证闭环验收** | 无客观实证则不标记完成 | 仅当测试轨迹、代码 Diff、引用审计或回测报告通过验证时，验收门禁才会放行。 |

---

## 空间产品模型：3 大房间 × 4 按需工作台

- **Work (`/studio`)** — 直接创作画布，按规范顺序承载四个模块化按需工作台（`Copilot` 内置；`Coding`、`Research`、`Quant` 按需安装）。
- **Team (`/bots`)** — 两层自主协作团队（`Boss` + 按需 `Bots` + 可选 `Rooms`），严格限定在**已安装工作台**范围内。
- **Supervision (`/dashboard`)** — 只读运行账本、执行时间线、证据包与全局审计回执。

<div align="center">

<img alt="Custos 四大按需工作台：Copilot、Coding、Research、Quant" src="../assets/demo-studio.gif" width="100%">

</div>

---

## 两层自主团队 (`Boss` + `Bots`)

<div align="center">

<img alt="Custos 团队架构：人类监管者、单例 Boss、按需 Bots 与可选 Rooms" src="../assets/demo-team.gif" width="100%">

</div>

- **单例 `Boss`** — 启动时自动初始化。统筹跨工作台目标，将受限子任务委派给对应 Bot，并汇总审批请求交由人类确认。
- **按需 `Bots`** — 仅可基于已安装工作台模板创建。每个 Bot 绑定单一工作台并拥有隔离持久化记忆（`persona:<bot_id>`）。
- **可选 `Rooms`** — 渐进式披露的多 Bot 协作群聊，支持显式 `@mention` 交接并硬性限制 **`最多 3 跳`**，防止失控循环。

---

## 系统架构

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

## 快速启动与质量门禁

```bash
# 1. 启动本地优先守护进程（默认 http://127.0.0.1:3000）
cargo run -p custos-daemon

# 2. 启动桌面工作室 UI（默认 http://localhost:1420）
npm --prefix apps/desktop/ui install
npm --prefix apps/desktop/ui run dev

# 3. 校验架构边界、构建桌面 UI 并运行 86 项 Canvas 冒烟测试
cargo xtask check-boundaries
npm --prefix apps/desktop/ui run build
node tests/desktop/canvas-smoke.mjs
```

---

## 文档中心

- **[文档总览](../README.md)** — 架构、开发与技术参考总索引。
- **[架构规范](../architecture/README.md)** — 内核、权限网关、OI、Boss & Bots、Chat Intelligence UI 与桌面交互规范。
- **[开发手册](../development/README.md)** — Monorepo 结构、工程规范与验证基线。
- **[技术参考](../reference/README.md)** — 系统不变量（`INV-01..INV-14`）、命名规范与术语表。
- **[总规范文档 (SSOT)](../../Custos.md)** — Custos SADE 权威完整技术规范。
