<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/banner-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="../assets/banner.png">
  <img alt="Custos — Môi trường Phát triển Agent Có Giám sát (SADE)" src="../assets/banner.png" width="100%">
</picture>

<br />

[![Rust](https://img.shields.io/badge/Core-Rust%202021-orange?style=flat-square&logo=rust)](../../Cargo.toml)
[![Desktop](https://img.shields.io/badge/Studio-Tauri%20v2%20%2B%20React%2019-3b82f6?style=flat-square&logo=react)](../../apps/desktop/ui/package.json)
[![Storage](https://img.shields.io/badge/State-SQLite%20WAL%20%2B%20CAS-10b981?style=flat-square&logo=sqlite)](../../platform/storage)
[![Architecture](https://img.shields.io/badge/SADE-Ring%200%E2%80%932%20Boundary%20Gated-8b5cf6?style=flat-square)](../architecture/README.md)

[EN](../../README.md) · **[VI](README.vi.md)** · [DE](README.de.md) · [ZH](README.zh.md) · [JA](README.ja.md) · [KO](README.ko.md) · [ES](README.es.md)

</div>

---

> **Môi trường Phát triển Agent Có Giám sát (SADE) — Local-First, Ràng buộc Bằng chứng, Con người Làm chủ.**

**Custos** là studio desktop và daemon runtime viết bằng Rust theo kiến trúc local-first cho công việc AI có giám sát trên 4 lĩnh vực: vận hành cá nhân, kỹ thuật phần mềm, nghiên cứu khoa học và phân tích định lượng. Thay vì là một khung chat tạm thời hay vòng lặp đa-agent hộp đen, Custos đảm bảo trạng thái bền vững bằng SQLite WAL single-writer, cơ chế cấp quyền hai pha, cô lập Git worktree và chỉ công nhận hoàn thành khi có bằng chứng thực nghiệm.

---

## Ba Trụ Cột Bất Biến

| Trụ cột | Nguyên lý | Đảm bảo kiến trúc |
| :--- | :--- | :--- |
| **P1 — Task First-Class** | Nhiệm vụ sống sót qua phiên, tab và sự cố | Lưu trữ SQLite WAL single-writer, khôi phục tất định sau crash và Command Ledger bất biến. |
| **P2 — Đề xuất ≠ Quyết định ≠ Tác động** | AI đề xuất; Kernel cấp phép; Gateway thực thi | Mô hình phát sinh `ActionIntent`; Kernel ký `ExecutionPermit` dùng một lần; Sandbox / Outbox thực thi. |
| **P3 — Hoàn thành Có Bằng chứng** | Không hoàn thành nếu thiếu bằng chứng khách quan | Tiêu chí nghiệm thu chỉ đạt khi có artifact kiểm chứng (test trace, diff, kiểm tra trích dẫn, backtest). |

---

## Mô Hình Không Gian: 3 Phòng × 4 Workbench Theo Nhu Cầu

- **Work (`/studio`)** — Không gian làm việc trực tiếp chứa 4 Workbench theo thứ tự chuẩn (`Copilot` tích hợp sẵn; `Coding`, `Research`, `Quant` cài đặt theo nhu cầu).
- **Team (`/bots`)** — Điều phối đội ngũ AI hai tầng (`Boss` + `Bots` theo nhu cầu + `Rooms` tùy chọn) giới hạn nghiêm ngặt trong **các Workbench đã cài đặt**.
- **Supervision (`/dashboard`)** — Sổ cái giám sát chỉ đọc, dòng thời gian chạy, gói bằng chứng và biên lai kiểm toán.

<div align="center">

<img alt="4 Workbench của Custos: Copilot, Coding, Research, Quant" src="../assets/demo-studio.gif" width="100%">

</div>

---

## Đội Ngũ Tự Trị Hai Tầng (`Boss` + `Bots`)

<div align="center">

<img alt="Kiến trúc Đội ngũ Boss và Bots của Custos" src="../assets/demo-team.gif" width="100%">

</div>

- **`Boss` (Điều phối duy nhất)** — Tự động khởi tạo khi chạy daemon. Lập kế hoạch liên-workbench, ủy quyền tác vụ con cho từng Bot và tổng hợp yêu cầu phê duyệt về cho con người.
- **`Bots` (Chuyên gia theo nhu cầu)** — Tạo từ template của Workbench đã cài đặt. Mỗi Bot gắn với đúng 1 Workbench và có bộ nhớ tách biệt (`persona:<bot_id>`).
- **`Rooms` (Phòng nhóm tùy chọn)** — Hội thoại nhiều Bot theo cơ chế progressive disclosure, chuyển tiếp `@mention` có chặn trên **`tối đa 3 hop`**.

---

## Kiến Trúc Hệ Thống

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

## Khởi Chạy Nhanh & Cổng Kiểm Chứng

```bash
# 1. Khởi chạy daemon local-first (mặc định http://127.0.0.1:3000)
cargo run -p custos-daemon

# 2. Khởi chạy Desktop Studio UI (mặc định http://localhost:1420)
npm --prefix apps/desktop/ui install
npm --prefix apps/desktop/ui run dev

# 3. Kiểm tra ranh giới kiến trúc, build UI & bộ 86 test smoke
cargo xtask check-boundaries
npm --prefix apps/desktop/ui run build
node tests/desktop/canvas-smoke.mjs
```

---

## Trung Tâm Tài Liệu

- **[Tổng quan Tài liệu](../README.md)** — Mục lục chính cho toàn bộ tài liệu SADE.
- **[Đặc tả Kiến trúc](../architecture/README.md)** — Kernel, Authority Gate, OI, Boss & Bots, Chat Intelligence UI và Desktop Interaction Map.
- **[Tài liệu Phát triển](../development/README.md)** — Cấu trúc monorepo, tiêu chuẩn kỹ thuật và kiểm thử.
- **[Tra cứu Kỹ thuật](../reference/README.md)** — Hệ bất biến (`INV-01..INV-14`), quy ước đặt tên và bảng thuật ngữ.
- **[Đặc tả Tổng thể (SSOT)](../../Custos.md)** — Tài liệu đặc tả chuẩn gốc của Custos.
