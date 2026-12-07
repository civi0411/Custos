<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/banner-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="../assets/banner.png">
  <img alt="Custos — Supervised Agent Development Environment (SADE)" src="../assets/banner.png" width="100%">
</picture>

<br />

[![Rust](https://img.shields.io/badge/Core-Rust%202021-orange?style=flat-square&logo=rust)](../../Cargo.toml)
[![Desktop](https://img.shields.io/badge/Studio-Tauri%20v2%20%2B%20React%2019-3b82f6?style=flat-square&logo=react)](../../apps/desktop/ui/package.json)
[![Storage](https://img.shields.io/badge/State-SQLite%20WAL%20%2B%20CAS-10b981?style=flat-square&logo=sqlite)](../../platform/storage)
[![Architecture](https://img.shields.io/badge/SADE-Ring%200%E2%80%932%20Boundary%20Gated-8b5cf6?style=flat-square)](../architecture/README.md)

[EN](../../README.md) · [VI](README.vi.md) · [DE](README.de.md) · [ZH](README.zh.md) · **[JA](README.ja.md)** · [KO](README.ko.md) · [ES](README.es.md)

</div>

---

> **監督付きエージェント開発環境 (SADE) — ローカルファースト・客観的実証・人間主導。**

**Custos** は、個人業務・ソフトウェア開発・科学研究・クオンツ分析のためのローカルファーストなデスクトップスタジオ兼 Rust デーモンランタイムです。一時的なチャットラッパーではなく、単一ライター SQLite WAL 永続化、二段階権限調停、隔離 Git worktree、および客観的エビデンス検証によって、すべてのタスク完了を厳密に統制します。

---

## 3 つの不変の柱

| 柱 | 原則 | アーキテクチャ保証 |
| :--- | :--- | :--- |
| **P1 — タスク第一級設計** | タスクはセッション・タブ・クラッシュを超えて存続する | 単一ライター SQLite WAL 永続化、決定的クラッシュ復旧、冪等な Command Ledger。 |
| **P2 — 提案 ≠ 決定 ≠ 実行** | AI が提案し、カーネルが許可し、ゲートウェイが実行する | モデルは `ActionIntent` を生成し、カーネルが使い捨て `ExecutionPermit` を発行、OS サンドボックス / Outbox が実行。 |
| **P3 — エビデンスに基づく完了** | 客観的実証なしに完了としない | テストログ、差分、引用監査、バックテスト検証などの証跡が揃った場合のみ完了ゲートを通過。 |

---

## 空間プロダクトモデル：3 ルーム × 4 オンデマンド・ワークベンチ

- **Work (`/studio`)** — 4 つのモジュラー・ワークベンチを標準順でホストする作業キャンバス（`Copilot` 標準内蔵、`Coding`・`Research`・`Quant` オンデマンド導入）。
- **Team (`/bots`)** — **導入済みワークベンチ**に厳密に限定された 2 層自律チーム（`Boss` + オンデマンド `Bots` + オプション `Rooms`）。
- **Supervision (`/dashboard`)** — 全ワークベンチ横断の読み取り専用実行台帳、タイムライン、エビデンス束、監査レシート。

<div align="center">

<img alt="Custos 4 ワークベンチ: Copilot, Coding, Research, Quant" src="../assets/demo-studio.gif" width="100%">

</div>

---

## 2 層自律チーム (`Boss` + `Bots`)

<div align="center">

<img alt="Custos チームアーキテクチャ: 人間オペレータ・Boss・Bots・Rooms" src="../assets/demo-team.gif" width="100%">

</div>

- **シングルトン `Boss`** — 起動時に自動シード。導入済みワークベンチ横断の計画を立て、各 Bot へ委譲し、承認要求を人間へ集約します。
- **オンデマンド `Bots`** — 導入済みワークベンチのテンプレートからのみ作成可能。各 Bot は 1 つのワークベンチと独立メモリ（`persona:<bot_id>`）に紐づきます。
- **オプション `Rooms`** — 複数 Bot の協調スレッド。明示的な `@mention` ハンドオフを **`最大 3 ホップ`** に制限し暴走を防ぎます。

---

## システムアーキテクチャ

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

## クイックスタート & 品質ゲート

```bash
# 1. ローカルファースト・デーモン起動（既定 http://127.0.0.1:3000）
cargo run -p custos-daemon

# 2. デスクトップスタジオ UI 起動（既定 http://localhost:1420）
npm --prefix apps/desktop/ui install
npm --prefix apps/desktop/ui run dev

# 3. 境界ゲート・UI ビルド・86 項目 Canvas スモークテスト実行
cargo xtask check-boundaries
npm --prefix apps/desktop/ui run build
node tests/desktop/canvas-smoke.mjs
```

---

## ドキュメントハブ

- **[ドキュメント概要](../README.md)** — アーキテクチャ・開発・リファレンスの総合目次。
- **[アーキテクチャ仕様](../architecture/README.md)** — カーネル、Authority Gate、OI、Boss & Bots、Chat Intelligence UI、デスクトップ仕様。
- **[開発者ハブ](../development/README.md)** — モノレポ構成、エンジニアリング基準、検証ベースライン。
- **[技術リファレンス](../reference/README.md)** — システム不変条件（`INV-01..INV-14`）、命名規則、用語集。
- **[マスター仕様書 (SSOT)](../../Custos.md)** — Custos SADE の正式仕様書。
