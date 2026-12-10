# Custos Mobile — OOP Architecture & Host-Centric Pocket Command Center

> **Status:** Active (`apps/mobile/native/core` + `apps/mobile/ui`) — mirrors `apps/desktop/{native,ui}`.

## Architectural Philosophy (Host Live Mirror x Custos Multi-Workbench Depth)

Custos Mobile organizes remote control around four explicit surfaces with strict separation between daily work and account/setup administration:

1. **5 Keep-Alive Work Tabs (`Home | Host | Sessions | Team | Ops`):**
   - **Home (`FeedScreen`):** Actionable triage (`Needs You` with 1-tap `Approve All`), a live **This Computer** summary card (open repos, worktrees, live terminals, active sessions), running sessions, and direct-to-chat Boss & Specialist shortcuts.
   - **Host (`WorkspacesScreen`):** Live mirror of what the paired host currently has open — grouped by Project/Repo with per-worktree dirty/terminal/session/branch badges (`Open on Host`), a first-class **GitHub** repo & URL launcher (`Clone & Open` via `v1.github.repos.clone` or open already-cloned repos directly), and `Tasks` (`List | Board` with snap scrolling and 2-step delete confirmation).
   - **Sessions (`SessionsScreen`):** Cross-workbench session directory (`Needs You / Working / Recent`) with workbench handoff and safe deletion.
   - **Team (`TeamScreen`):** Boss, Specialist Bots, and Group Rooms directory; selecting any target opens a dedicated full-screen `TeamChatStage` above the bottom tab bar to eliminate double headers and keyboard occlusion.
   - **Ops (`OpsScreen`):** Pure operational governance (`Guard & Safety` approvals, F02-honest 2-step Quant draft halt, domain pulse cards, `MCP & Jobs`) — free of account/setup clutter.
2. **Dedicated Account & Settings Hub (`MobileAccountSheet`):**
   - Accessible from the top-right Account avatar/button on the shell header.
   - Consolidates **Profile & GitHub Identity**, **Connected Computers & Pairing**, **Provider Usage & Quotas**, **Mobile Preferences** (Theme, Default Workbench, Tool Approval Policy, Confirm Destructive Actions), and **Host Storage & Cache Pruning** in one clearly structured grouped-list hub.
3. **Unified Launch Flow (`NewWorkspaceSheet`):**
   - Triggered from Home or Host to open an existing host worktree, create a new Git worktree/branch (`v1.workspaces.create`), paste/browse a GitHub repo/PR/Issue to clone or open with pre-seeded context (`v1.github.repos.clone`, `v1.github.prs.list`, `v1.github.issues.list`), or launch a standalone workbench session.
4. **Full-Screen Spatial `WorkspaceSessionStage`:**
   - Steps above the root tab bar for 100% vertical space. Tapping `[N]` or swiping horizontally on the session header shrinks the live session card (`scale(0.91)` with right-origin peek strip) to expose `Places` (`Source Control +add -del`, `Files`, `PR & CI Checks`), open `Chat` & `Terminal` tabs, and 1-tap `Other Workspaces` switching.

## Physical OOP Layer Separation

- **`apps/mobile/native/core/` (Zero-UI, Zero-React, Zero-Expo):**
  - `domain/`: `CustosThemeTokens.ts`, `CustosMascotCatalog.ts` (16 original Custos Nocturnal Owl & Woodland Guardian mascots + 9 SVG outfits), `DurableDraftStore.ts` (debounced persistence + failed-send rollback), `MobileModels.ts`, `TransportPorts.ts` (`CommandIdPolicy` aligned with daemon RPC access specs).
  - `application/`: `MobileCoreContainer.ts` + 8 topic services (`PairingService`, `TriageService`, `TeamService`, `SessionService`, `SourceControlService`, `TerminalAndOpsService`, `WorkPulseService`, `SetupAndSettingsService`).
  - `infrastructure/`: `CustosDirectRpcTransport.ts` (`POST /api/rpc` with `X-Custos-Caller-Scope: mobile` + `Authorization: Bearer` + SSE `/api/events/global`), `UniversalVaultAdapter.ts`.
- **`apps/mobile/ui/` (Spatial Pocket Command Center UI + Expo Router Shell):**
  - `src/components/`: `MobileAccountSheet.tsx` (Account, GitHub Profile, Computers, Usage, Preferences, Storage), `NewWorkspaceSheet.tsx` (Host / GitHub / Quick Chat launcher), `PowerComposer.tsx` (single-textarea auto-grow composer, durable drafts, `@` autocomplete, Model/Effort options, `Plan`, `Stop`, `Steer`), `RichMessageView.tsx` (headings, lists, tables, blockquotes, links, code blocks with `Wrap`/`Copy`, `RunStepsDisclosure`), `BottomSearchBar.tsx`, `MobileBotAvatar.tsx`, `PairingSheet.tsx`, `MobileSetupSheet.tsx`, `MobileSettingsSheet.tsx`.
  - `src/screens/`: `FeedScreen.tsx`, `WorkspacesScreen.tsx`, `SessionsScreen.tsx`, `TeamScreen.tsx`, `OpsScreen.tsx`, `BotInspectorDrawer.tsx`.
  - `src/screens/workspace-stage/`: `WorkspaceSessionStage.tsx`, `StageSpatialSidebar.tsx`, `MobileSourceControlDrawer.tsx` (`Changes | Commits | GitHub PRs/Issues/CI + Create PR`), `MobileTerminalAndFilesDrawer.tsx`, `MobileFileExplorerDrawer.tsx`.
  - `dist/`: Production bundle served by `custos-daemon` via `v1.mobile.bundle.{manifest,chunk}`.
