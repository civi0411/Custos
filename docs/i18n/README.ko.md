<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/banner-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="../assets/banner.png">
  <img alt="Custos — 감독형 에이전트 개발 환경 (SADE)" src="../assets/banner.png" width="100%">
</picture>

<br />

[![Rust](https://img.shields.io/badge/Core-Rust%202021-orange?style=flat-square&logo=rust)](../../Cargo.toml)
[![Desktop](https://img.shields.io/badge/Studio-Tauri%20v2%20%2B%20React%2019-3b82f6?style=flat-square&logo=react)](../../apps/desktop/ui/package.json)
[![Storage](https://img.shields.io/badge/State-SQLite%20WAL%20%2B%20CAS-10b981?style=flat-square&logo=sqlite)](../../platform/storage)
[![Architecture](https://img.shields.io/badge/SADE-Ring%200%E2%80%932%20Boundary%20Gated-8b5cf6?style=flat-square)](../architecture/README.md)

[EN](../../README.md) · [VI](README.vi.md) · [DE](README.de.md) · [ZH](README.zh.md) · [JA](README.ja.md) · **[KO](README.ko.md)** · [ES](README.es.md)

</div>

---

> **감독형 에이전트 개발 환경 (SADE) — 로컬 우선, 객관적 증거 기반, 인간 주도.**

**Custos**는 개인 운영, 소프트웨어 엔지니어링, 과학 연구 및 퀀트 분석을 위한 로컬 우선 데스크톱 스튜디오이자 Rust 데몬 런타임입니다. 일회성 채팅 래퍼가 아니라 단일 라이터 SQLite WAL 영속성, 2단계 권한 중재, 격리된 Git worktree 및 객관적 실증 검증을 통해 모든 작업 완료를 보장합니다.

---

## 세 가지 핵심 원칙

| 원칙 | 철학 | 아키텍처 보장 |
| :--- | :--- | :--- |
| **P1 — 태스크 일급 시민** | 태스크는 세션·탭·크래시를 넘어 지속됨 | 단일 라이터 SQLite WAL 영속성, 결정론적 크래시 복구 및 멱등 Command Ledger. |
| **P2 — 제안 ≠ 결정 ≠ 실행** | AI는 제안, 커널은 허가, 게이트웨이가 실행 | 모델은 `ActionIntent`를 생성하고 커널이 일회용 `ExecutionPermit`을 발급, OS 샌드박스/Outbox가 실행. |
| **P3 — 증거 기반 완료** | 객관적 증거 없이는 완료 불가 | 테스트 로그, Diff, 인용 감사, 백테스트 검증 등 실증 아티팩트가 충족될 때만 완료 게이트 통과. |

---

## 공간 제품 모델: 3개 룸 × 4개 온디맨드 워크벤치

- **Work (`/studio`)** — 표준 순서의 4개 모듈형 워크벤치를 호스팅하는 작업 캔버스 (`Copilot` 기본 내장; `Coding`, `Research`, `Quant` 온디맨드 설치).
- **Team (`/bots`)** — **설치된 워크벤치**로 엄격히 범위가 제한된 2계층 자율 팀 (`Boss` + 온디맨드 `Bots` + 선택형 `Rooms`).
- **Supervision (`/dashboard`)** — 전체 워크벤치에 걸친 읽기 전용 실행 원장, 타임라인, 증거 번들 및 감사 영수증.

<div align="center">

<img alt="Custos 4개 워크벤치: Copilot, Coding, Research, Quant" src="../assets/demo-studio.gif" width="100%">

</div>

---

## 2계층 자율 팀 (`Boss` + `Bots`)

<div align="center">

<img alt="Custos 팀 아키텍처: 인간 감독자, Boss, 온디맨드 Bots, Rooms" src="../assets/demo-team.gif" width="100%">

</div>

- **싱글톤 `Boss`** — 부팅 시 자동 시딩. 설치된 워크벤치 전반의 계획을 수립하고 Bot에게 하위 작업을 위임하며 승인 요청을 인간에게 집계합니다.
- **온디맨드 `Bots`** — 설치된 워크벤치 템플릿으로만 생성. 각 Bot은 하나의 워크벤치와 격리된 영구 메모리(`persona:<bot_id>`)에 바인딩됩니다.
- **선택형 `Rooms`** — 명시적 `@mention` 핸드오프가 **`최대 3홉`**으로 제한된 다중 Bot 협업 스레드입니다.

---

## 시스템 아키텍처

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

## 빠른 시작 및 품질 게이트

```bash
# 1. 로컬 우선 데몬 실행 (기본 http://127.0.0.1:3000)
cargo run -p custos-daemon

# 2. 데스크톱 스튜디오 UI 실행 (기본 http://localhost:1420)
npm --prefix apps/desktop/ui install
npm --prefix apps/desktop/ui run dev

# 3. 아키텍처 경계 게이트, UI 빌드 및 86개 Canvas 스모크 테스트 실행
cargo xtask check-boundaries
npm --prefix apps/desktop/ui run build
node tests/desktop/canvas-smoke.mjs
```

---

## 문서 허브

- **[문서 개요](../README.md)** — 아키텍처·개발·레퍼런스 통합 인덱스.
- **[아키텍처 명세](../architecture/README.md)** — 커널, Authority Gate, OI, Boss & Bots, Chat Intelligence UI 및 데스크톱 상호작용 맵.
- **[개발자 허브](../development/README.md)** — 모노레포 구조, 엔지니어링 표준 및 검증 기준.
- **[기술 레퍼런스](../reference/README.md)** — 시스템 불변식(`INV-01..INV-14`), 명명 규칙 및 용어집.
- **[마스터 명세서 (SSOT)](../../Custos.md)** — Custos SADE 공식 전체 명세.
