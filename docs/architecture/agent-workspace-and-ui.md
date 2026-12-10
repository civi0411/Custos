# Agent Workspace & Desktop UI Architecture

> **Classification:** Desktop Frontend & Presentation Specification 
> **Source of Truth:** Authoritatively governed by [Custos Master Specification](../../Custos.md). 
> **Standards Reference:** [Desktop UI Architecture Standards](../../.agents/rules/desktop_ui_architecture_standards.md).

---

## 1. Product Identity & Design Principles

Custos provides a **Supervised Agent Development Environment (SADE)** with a local-first desktop workspace built with **React 19, TypeScript, Vite, Tailwind CSS, and Tauri v2**.

### Inviolable UI Invariants

1. **Strict Real-Data (no simulated outputs) Policy:** Synthetic placeholders, dummy branches, or fabricated agent activities are prohibited in production components. Every displayed entity (Workspaces, Tasks, Sessions, Worktrees, Git Dirty Counts) reflects 100% genuine data queried from `DaemonClient` RPC (`v1.workspaces.*`, `v1.tasks.*`, `v1.sessions.*`).
2. **Worktree-Anchored Execution:** Every conversation session, terminal instance, diff viewer, and file editor is explicitly anchored to a physical worktree path and `workspace_id`.
3. **Decoupled Presentation & Authority:** Navigating between workbench screens or UI lenses is a read-only projection that never dispatches side-effects or grants execution permits.
4. **Single Master Specification:**
 - **`AppContext`**: Authoritative owner of global `workspaces`, `activeWorkspaceId`, `tasks`, and daemon connectivity status.
 - **`CanvasLayout` (`canvas_layout.ts`)**: Authoritative owner of per-workbench tab layouts, split ratios, and inspector toggles.

---

## 2. Distinct Architectural Concepts (Never Conflate)

| Concept | Meaning | Prohibited Misinterpretation |
|---|---|---|
| **Project Group** | High-level container of related repositories (e.g. `AgentHub`) | Not a single Git checkout |
| **Workspace / Repository** | Physical Git repository directory within the project | Not an abstract cloud workspace |
| **Worktree** | Concrete checkout directory where code runs and agents edit files | Not a detached virtual environment |
| **Task** | Goal, criteria, budget, revisions, and durable outcome state | Not an ephemeral chat tab |
| **Conversation Session** | Interaction turn sequence bound to a specific Task | Not execution authority |
| **Workbench Lens** | Specialized domain toolset (`assistant`, `coding`, `quant`, `research`) | Not a separate agent loop |
| **Run / WorkerRun** | Specific execution attempt in a task's graph | Not a new task |
| **Artifact** | Versioned output (patch, document, report, checkpoint) | Not an automated guarantee of task pass |

---

## 3. 3-Tier Navigation Hierarchy

The application chrome strictly enforces a 3-tier organizational model:

```

 Activity Rail (Home | Conversations | Tasks | Supervise)

 Tier 1: Project Group (AgentHub, 10 Repos) 
 
 Tier 2: Repository (Custos) 
 
 Tier 3: Worktree (dev [Primary Checkout]) 
 Tier 3: Worktree (feat/ui-overhaul) 
 
 Tier 2: Repository (AgentGateway) 
 Tier 3: Worktree (main [Primary Checkout]) 

```

1. **Tier 1 — Project Group:** Top-level project container opened via `⌘O`. Displays repository counts and global management controls.
2. **Tier 2 — Repository:** Physical Git repository with active branch tracking and worktree count badges.
3. **Tier 3 — Worktree:** The physical execution and checkout directory where agents run, compile, and edit files. Displays status chips (`primary`), dirty counts (`*12 files`), and live agent activity indicators.

### Context menus and Screen commands

Context menus are projections of commands for the object and scope that opened them. The shared host filters unavailable actions before rendering, enters keyboard focus, supports Arrow/Home/End and Escape, returns focus to a still-mounted trigger, and reports rejected commands through the application toast. A tab split command carries the clicked tab ID; it must not infer a different tab from the active tab. Menus close when their owning canvas scope or Screen changes. Screen tabs expose open, rename, pin/unpin and close through both pointer and keyboard context-menu entry points, while direct controls call the same `ScreenContext` operations. Menus do not grant authority: effectful commands still use their existing daemon and approval paths.

Coding file actions preserve workspace identity through split navigation. Canvas changed-file rows expose keyboard selection and a contextual Open/Open in Split/Copy Relative Path menu; backend mutations emit one workspace refresh event only after success. Task, Research source/claim/artifact, Bot roster/room and Quant position rows expose menus for the existing selection and safe copy actions. Editable surfaces keep their own native/browser context menu. The full cross-workbench interaction specification and desktop shell contract live in [the desktop core interaction map](desktop-core-interaction-map.md).

The inspector may pin the active resource tab by ID on the current `Screen`. Its workspace, session, and task bindings resolve against current daemon projections after restoration. A missing tab or missing required scope is an explicit unavailable state with an unpin action; it must never fall through to the newly active resource.

The right dock exposes one workspace Files explorer in each of the four workbenches when a workspace is bound. File navigation and open/split actions retain that workspace ID. Research Sources owns source records and citations; its list does not embed a second, truncated study-file tree. Dock reads discard late responses from an older tab or scope. Opening or restoring a Terminal view does not spawn a process; Start is an explicit user action, while a saved terminal binding may reconnect only to a session in the same workspace.

The desktop shell owns dock selection, focus and geometry. `RightSidebarDockPanels` composes domain views and their daemon-backed refresh lifecycle; Code panels, shared Files and domain-specific Research/Assistant/Quant/Bot views live in `shell/right-sidebar/`. Shared dock primitives own refresh affordances and keyboard/context-menu helpers. A domain panel receives scoped projections and commands as props; it does not resolve global selection, open a second data store, or call workspace filesystem I/O directly.

The shared Notes workbench keeps session scope, persistence, draft recovery and save lifecycle in `NotesWorkbenchPane`. `NotesEditorSurface` is a controlled presentation child for title, tags, Markdown editing and preview; it receives values and callbacks and does not call the daemon or hold a second copy of note records.

Addressed resource tabs preserve the target object identity in the URL and the tab's session/task/workspace bindings. Reopening the same target in the same scope focuses its existing tab; another note, draft, claim, or Outbox action remains independently addressable. Notes and Drafts use the tab-bound session, not whichever conversation becomes globally active later. An Outbox action deep link selects the exact record within its task scope and never approves or dispatches it as a navigation side effect.

Quant selection is shared only inside its Task scope (falling back to workspace/session when no Task is bound). Backtests and order commands require real Task and strategy IDs; session IDs and fabricated placeholders are not valid substitutes. Persisted positions carry Task ownership and use a Task/strategy/symbol/direction key; legacy rows with unknown Task ownership remain unassigned. Strategy-linked tabs retain the selected strategy, and order/position projections use the same Task and strategy scope. Missing risk evidence blocks effectful actions.

Paper order approval consumes a server-issued permit scoped to its Task and exact action payload. Live/non-paper approval remains fail-closed until a governed human-approval path is available. The Quant kill-switch only cancels local draft/awaiting-permit tickets; it reports approved/routed tickets left unchanged and does not claim broker cancellation.

Screen pointer actions use the persisted Screen array as their order source. Dragging reorders only Screens visible in the current workbench; duplicate clones the Screen's scoped layout/resource bindings into a fresh Screen ID and initializes a separate `(project, screenId)` tab state. Closing a Screen never dispatches run cancellation. The close path confirms only when persisted tab metadata marks unsaved content, and states that active runs continue. The Screen tab, right-click, and visible More button share the same action menu.

The Right Sidebar stays in the workspace flex row at every viewport width. It occupies a dedicated column after the canvas, so opening it reduces the canvas width instead of covering it. Its width is capped to the viewport while retaining a usable minimum; it never becomes an overlay drawer or modal. Escape closes it while focus is inside the panel; normal keyboard focus can move between the sidebar and canvas.

---

## 4. Visual Design Tokens: Graphite JetBlack Aesthetic

The desktop UI adopts a dark luxury visual language:

- **Canvas Background:** `#0D0E11` / `#101113`
- **Sidebar & Card Surfaces:** `#141518` / `#18181b`
- **Translucent Overlays:** `bg-white/[0.04]`, hover: `bg-white/[0.08]`
- **Borders & Dividers:** `border-white/6` (structural), `border-white/10` (cards), `border-white/14` (active)
- **Typography:**
 - UI Chrome, Buttons, Body Prose: Inter (`font-sans`)
 - File Paths, Git Hashes, Terminal Text, Shortcuts: JetBrains Mono (`font-mono text-[11px]`)
- **Status Dots & Indicators:**
 - Emerald (`bg-emerald-400`): Clean, synchronized with Git index.
 - Amber (`bg-amber-400`): Dirty, uncommitted modified or untracked files.
 - Pulsing Cyan / White: Active AI agent task executing in worktree.
 - Amber Shield (`Shield text-amber-300`): Blocked, waiting for human approval.

---

## 5. Four Sovereign Workbench Lenses

The central workspace canvas renders 4 specialized lenses over shared resources:

1. **Assistant / Copilot Workbench (`workbenches/assistant`):**
   - Personal productivity, email/message drafts, scheduled automations, MCP connectors, unified Action Inbox (held hooks, bots, outbox, memory proposals), personal memory facts, and revocable authority grants.
   - Outbox mediation view with two-phase human confirmation and `mcp://` / `a2a://` / `sandbox://` / `http(s)://` dispatch.
2. **Coding Workbench (`workbenches/coding`):**
 - Three-way file diffs, Git branch management, AST code navigators, and PTY terminal instances.
 - Isolated Git worktrees for candidate patch exploration.
3. **Research Workbench (`workbenches/research`):**
 - Literature exploration, interactive Jupyter notebook cells, claim synthesis, and passage anchoring.
 - 4-step ALCE verification pipeline view and experiment tracking.
4. **Quant Workbench (`workbenches/quant`):**
 - Financial market data charts (OHLCV), order ticket inspectors, backtesting tearsheets.
 - Statistical bias verifiers (`DeflatedSharpeVerifier`, `LookaheadBiasChecker`).

---

## 6. Component Directory Organization

All frontend components reside strictly within `apps/desktop/ui/src/`:

```text
apps/desktop/ui/src/
 api/ # Daemon RPC client, WebSocket streams, typed transports
 components/
 chat/ # Conversation pane, message cards, composer menu
 modals/ # Global overlays (settings, permissions, task creation)
 shell/ # App framing (ActivityRail, AppWorkspaceShell, TopBar)
 viewer/ # Dedicated viewers (Markdown, PDF, Diff, Companion)
 workbenches/ # Vertical lenses (assistant, coding, quant, research)
 context/ # AppContext, ThemeContext, canvas_layout
 lib/ # Shared utility functions, formatters, tokens
```

*File Ceiling Rule:* No single component file may exceed **600 lines**. Complex sub-views are decomposed into discrete child components within the module directory.

---

## 7. Mandatory Quality Gates

Every frontend modification must pass two automated quality gates prior to commit:

1. **TypeScript & Vite Compilation Gate:**
 ```bash
 npm --prefix apps/desktop/ui run build
 ```
 *Requirement:* Exit code 0 with zero TypeScript errors or bundling warnings.

2. **Canvas Smoke Test Suite Gate:**
 ```bash
 node tests/desktop/canvas-smoke.mjs
 ```
 *Requirement:* 100% of tests must pass (pass 43+, fail 0). Never break tab tree operations, split-pane mechanics, draft persistence, or workspace recovery.

Supervision Console is the single cross-workbench owner for run lifecycle, triage, results, history and execution inspection. Do not add a second global Agent Activity list to the Studio shell from the narrower JobRegistry projection. `shell/NotificationInbox.tsx` owns a bounded titlebar projection of terminal daemon runs and canonical Persona Triage items (`NeedsYou` and `TaskResult`): it prefers a canonical item when a run is linked, deduplicates that run, and deep-links to the exact Supervision run. Persona item listing accepts an optional bounded limit; existing callers without a limit retain current behavior. Inbox clicks never resolve or mutate a Persona item. Read markers are local to this desktop installation; a successful run is not evidence that its Task passed the Completion Gate. `shell/AppTopBar.tsx` owns only placement and overlay coordination. The status bar remains the owner of provider usage and host resource telemetry.

## 8. Shared Orca Spatial Co-Creation & Team Symbiosis Contract

Every Domain Workbench pane operates as an Orca-grade spatial co-creation cockpit connected seamlessly to Room 2 (`Boss & Bots`) and Room 3 (`Supervision`):

1. **Zero-Loss 60/40 Split Co-Creation (`SplitCoCreationRouter`)**: Invoking `onAskAgent` or a `SpatialPinPopover` action from any populated domain pane keeps the origin Artifact visible on the left (`60%`) and opens/focuses Conversation (or a tiled `@bot` view) in `'split'` on the right (`40%`), auto-creating a scoped session when needed. Inline annotations during an active run can dispatch direct guidance via `steerWorkspaceAgent`.
2. **Proactive Agent Panel Docking (`present_workbench_view`) & Opposing-Pane Chips**: Daemon tool `present_workbench_view` emits `PresentWorkbenchSurface`, causing `OrcaTabbedContainer` / `AppWorkspaceShell` to tile or focus the named artifact pane (`tearsheet`, `alpha`, `execution`, `risk_audit`, `literature`, `findings`, `lab`, `artifacts`, `drafts`, `files`, `browser`) live beside Chat. `IntelligenceTurnView` also projects clickable domain resource chips onto the opposing pane.
3. **Actor-Tagged Live Telemetry & Staged Candidate Conflict Safety (`changedOnDisk`)**: Mutating tool calls emit `DaemonBroadcastEvent::DomainDataUpdated { workbench_id, topic, workspace_id, task_id, actor }`. `agentMutationStore.ts` attributes changes (`Co-Pilot` vs `@<persona_id>`) and guards unsaved human edits across Drafts, Notebook cells, and Alpha formulas by staging incoming revisions inside `<RedlineDiffView />` (`Apply Candidate` / `Keep Mine`) instead of silently overwriting.
4. **1-Click Tabbar Cockpits, Spatial Pinning & Conversation Navigation**: `CockpitPresetMenu.tsx` exposes curated 2–3 pane domain Cockpits directly on `OrcaTabbedContainer`'s tabbar without Git-only blocking for reading/quant/research modes. `SpatialPinPopover.tsx` uses `signatureOf(selection)` flicker-free selection handling across highlighted paper excerpts, Tearsheet drawdown ranges, K-line bars, Notebook cells + tracebacks, Cohort bars, and Draft paragraphs, offering **`Ask Co-Pilot (Split)`**, **`Delegate to @Bot/@Boss`**, and **`Save to Memory`**. Long conversations include a right-margin `TurnNavigatorRail`.
5. **Cross-Room `StudioHandoffRouter` & Universal `Team` Right-Dock**: Navigating from `/bots` deliverables, `BlackboardArtifactBar`, `DelegationDeliverablesMatrix`, or `/dashboard` to `/studio` routes deterministically via typed query parameters (`/studio?lens=...&ws=...&tab=...&url=...&cockpit=...&bot=...`). All 4 workbenches include a `Team` right-dock inspector (`bot_activity` + Shared Blackboard) so pending Bot approvals and Blackboard artifacts remain accessible inside Studio.
6. **Domain-Native Visualizers**: Quant delivers `# @param` live tuners, walk-forward/PBO sweep runner, Tearsheet SVG hover crosshair + drawdown brushing + recovery lifecycle, 3 signed zero-anchored `CohortAttributionCharts`, and K-line `quant_indicators_compute` overlays + virtual paper fill slippage deviation; Research delivers full-text section reading + DOI/claim extraction, per-cell Notebook `<MessageSquarePlus />` + `[n]` execution-order checks + `Promote to Method`, Unsloth `TrainingRunsPane` co-creation, `ArtifactInspector` `Reproduce vN`, offline `CsvTableChart`, deterministic `TraceabilityReviewerCard` (citations, untraced numbers, freshness, stats-integrity seeds/causal checks), and multi-target (`Coding | Quant | @Boss`) synthesis handoffs.
