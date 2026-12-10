# Desktop & Backend Core Interaction Map

> **Source of Truth:** [`../../Custos.md`](../../Custos.md) · **Architecture Index:** [`README.md`](README.md)

## 1. System Topology & 3 Spatial Rooms

Custos is a Supervised Agent Development Environment (SADE) built on a single durable control plane (`custos-daemon`) and three calm desktop rooms:

1. **Work (`/studio`)** — Direct maker canvas hosting four modular, on-demand Workbenches in canonical order: **Copilot · Coding · Research · Quant**.
2. **Team (`/bots`)** — Autonomous delegation & approval workspace (**Boss · Bots · Rooms**).
3. **Supervision (`/dashboard`)** — Cross-workbench run history, operational ledger, and audit receipts.

```mermaid
flowchart TD
    UI["Desktop UI (React 19 / Tauri v2)\nWork · Team · Supervision"] -->|JSON-RPC / SSE| SDK["custos-sdk / DaemonClient"]
    SDK -->|Loopback HTTP / IPC| DAEMON["custos-daemon (Sole Composition Root)"]
    DAEMON --> ENG["platform/engine (Kernel, Authority, OI, Verifiers)"]
    DAEMON --> INT["platform/integrations (Providers, Sandboxes, PTY, Relays)"]
    DAEMON --> STORE["platform/storage (Single-Writer SQLite WAL & CAS)"]
    DAEMON --> WB["workbenches/{assistant,coding,research,quant}"]
    ENG --> CONT["platform/contracts (Ring 0 · Zero I/O)"]
    STORE --> CONT
    INT --> CONT
    WB --> CONT
```

---

## 2. Desktop Shell Grammar (macOS · Windows · Web)

- **Titlebar (`AppTopBar.tsx`, `h-9`, 3-column true-center grid):**
  - **Left (~300px parity across OSes):** macOS Tauri reserves `70px` for native traffic lights; Windows/Linux Tauri & Web display the **Custos Snowy Owl** emblem + `Custos` wordmark, followed by `< >` history navigation and the compact **Active-Expanding Workbench Switcher** (`Copilot · Coding · Research · Quant` — crisp Lucide icons where only the active workbench expands with its label).
  - **Center:** Dead-center Command Center trigger (`⌘K` / `Ctrl+K`) with generous draggable titlebar whitespace on both sides.
  - **Right:** Layout panel toggles (`Left · Bottom · Right`), notifications, and flush Windows 11 native controls (`h-9 w-9`) when `!isMac && isTauri()`.
- **Outer Navigation Rail (`ActivityRail.tsx`):** Strictly neutral monochrome with frosted blur active state (`backdrop-blur-sm`) — never tinted by workbench colors.
- **Per-Workbench Typography Accent:** Backgrounds remain clean neutral Obsidian/Paper; inside `[data-workbench]`, `--color-workbench-accent` tints headings, active tabs, icons, and focus rings (**Copilot** Sky Blue · **Coding** Mint Emerald · **Research** Violet · **Quant** Amber Gold), paired with cute chibi Custos Owl mascots inside welcome/empty views.

---

## 3. Left Sidebar Architecture & 4-Level Workspace Lifecycle

`WorkspaceSidebar.tsx` enforces a unified 4-tier chrome across all four workbenches (`SidebarHeaderBar`, unified Search/Filter + `Clear`, `CollapsibleSection` body, and `SidebarFooterBar` with `Hidden (N)` drawer + `Current` reveal button):

| Level | Action | Behavior & Safety Guard |
| :--- | :--- | :--- |
| **1. Close Tab / Split Pane** | `×`, `⌘W`, context menu `Close / Close Others / Close Right / Close Split Pane` | Closes tab/pane cleanly; prompts confirmation if a linked agent run is actively executing. |
| **2. Sleep Worktree** | Context menu `Sleep Worktree` (`custos:sleep-workspace`) | Closes all open tabs for that worktree to free resources, dims row with Moon cue, preserves git checkout & history; clicking wakes it. |
| **3. Hide / Remove from Custos** | `Hide from Sidebar` (localStorage + `Hidden (N)` restore) · `Remove Project` (`v1.workspaces.archive(id, delete_physical=false)`) | Non-destructive to disk files; auto-selects successor workspace if active. |
| **4. Delete Worktree** | Hover `Trash2` or context menu `Delete Worktree…` (`WorkspaceLifecycleModal`) | Blocks deletion of Primary Worktree (directs to `Remove Project`); runs `v1.workspaces.inspect_dirty` pre-flight check, supports `Force Delete` on git refusal, and auto-selects successor worktree. |

---

## 4. Command Lifecycle & Physical Mapping

Every mutation flows through: `UI Action` → `DaemonClient (v1.<domain>.<method>)` → `LocalApiDispatcher` → `Two-Phase Authority (authorize() -> ExecutionPermit)` → `Sandboxed execute()` → `Single-Writer SQLite WAL + CAS` → `SSE Event Projection`.

| Layer | Crate / Path | Key Invariant |
| :--- | :--- | :--- |
| Ring 0 Contracts | `platform/contracts/` | Zero I/O pure domain types & port traits |
| Ring 1 Storage | `platform/storage/` | Single-writer SQLite WAL & content-addressed artifacts |
| Ring 1 Integrations | `platform/integrations/` | Model codecs, OS sandboxes, PTY, compute relays |
| Ring 2 Engine | `platform/engine/` | Governed loop, OI Pareto selector, Completion Gate |
| Ring 3 Workbenches | `workbenches/{assistant,coding,research,quant}/` | Isolated vertical domain packs |
| Composition Root | `apps/daemon/` | Sole runtime wiring & Local API dispatcher |
| Desktop Shell | `apps/desktop/{native,ui}/` | Tauri v2 host + React 19 UI (`<= 600` LOC per file) |

---

## 5. Cross-Room Continuity, Orca Spatial Split & Boss/Bots Symbiosis

- **Work (`/studio`) Spatial Co-Creation**: Calling Agent assistance from an artifact pane opens/focuses Conversation (or a tiled `@bot` thread) in `'split'` (`60/40`) so human visual context is never occluded; tabbar `CockpitPresetMenu` arranges 2–3 pane workflows per workbench in one click. Agents can also proactively dock domain panels via `present_workbench_view` (`PresentWorkbenchSurface` SSE).
- **Right Dock Parity**: All 4 Workbenches expose a `Team` inspector tab alongside their domain tabs so pending Bot `needs_you` triage, `ask_questions`, permits, and Shared Blackboard artifacts stay actionable without leaving `/studio`.
- **Deterministic Step-In (`StudioHandoffRouter`)**: Navigating from `/bots` deliverables, Blackboard cards, or `/dashboard` supervision rows uses `/studio?lens=<wb>&ws=<id>&tab=<tab>&url=<uri>&cockpit=<preset>&bot=<id>` to activate the exact workbench, workspace, pane, and companion bot atomically.
- **Conversation <-> Team Fluidity**: Typing `@bot` in `/studio` (even after quoted `SpatialPin` excerpts) dispatches an attributed background turn with an inline persistent tracking card (`Tile @bot Here`), while `Hand Off to @Bot/@Boss` promotes active workbench context straight to autonomous execution.
