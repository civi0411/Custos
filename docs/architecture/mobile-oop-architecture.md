# Custos Mobile 2.0 — OOP Architecture & Spatial Pocket Command Center

> **Status:** Active (`apps/mobile/native/core` + `apps/mobile/ui`) — mirrors `apps/desktop/{native,ui}`.

## 1. Architectural Philosophy (Orca Ergonomics × Custos Multi-Workbench Depth)

Custos Mobile 2.0 combines two complementary interaction models:

1. **5 Keep-Alive Cross-Host Command Tabs (`Feed | Team | Sessions | Work | Ops`):** Zero unmount latency when switching root lenses, bottom-anchored thumb search & `[+]` actions (`BottomSearchBar`), and 1:1 Desktop color parity (`Warm Obsidian #171716` & `Warm Paper #faf9f6` + 4 Workbench accents).
2. **Full-Screen Spatial `WorkspaceSessionStage`:** Entering any workspace steps above the root tab bar to claim 100% of vertical screen height. Tapping the `[N]` tab counter shrinks the live session card (`scale(0.91)` with `84px` left peek strip) to expose `Places` (`Source Control +add -del`, `Files`), open `Chat` & `Terminal` tabs, and 1-tap `Other Workspaces` teleportation.

## 2. Physical OOP Layer Separation

- **`apps/mobile/native/core/` (Zero-UI, Zero-React, Zero-Expo):**
  - `domain/`: `CustosThemeTokens.ts`, `CustosMascotCatalog.ts` (16 original Custos Nocturnal Owl & Woodland Guardian mascots + 9 SVG outfits), `DurableDraftStore.ts` (debounced persistence + failed-send rollback), `MobileModels.ts`, `TransportPorts.ts` (`CommandIdPolicy` excluding Read-classified PTY writes).
  - `application/`: `MobileCoreContainer.ts` + 7 topic services (`PairingService`, `TriageService`, `TeamService`, `SessionService`, `SourceControlService`, `TerminalAndOpsService`, `WorkPulseService`).
  - `infrastructure/`: `CustosDirectRpcTransport.ts` (`POST /api/rpc` with `X-Custos-Caller-Scope: mobile` + `Authorization: Bearer` + SSE `/api/events/global`), `UniversalVaultAdapter.ts`.
- **`apps/mobile/ui/` (Spatial Pocket Command Center UI + Expo Router Shell):**
  - `src/components/`: `PowerComposer.tsx` (collapsing pill-to-box composer, durable drafts, `@` file/bot autocomplete, Model/Effort/Autonomy options, `Plan`, `Stop` & `↳ Steer`), `RichMessageView.tsx` (code blocks with `Wrap`/`Copy` & `RunStepsDisclosure`), `BottomSearchBar.tsx`, `MobileBotAvatar.tsx` (`MobileBotFaceStack`), `PairingSheet.tsx`.
  - `src/screens/`: `FeedScreen.tsx`, `TeamScreen.tsx` (Boss & Specialist Bots + `Items · Threads · Memory` Bot Panel + Group Rooms), `SessionsScreen.tsx` (`Needs You / Working / Done` + Workbench Handoff), `WorkspacesScreen.tsx` (`Worktrees` + `Tasks` List & Horizontal Kanban Board), `OpsScreen.tsx` (`Guard` + `MCP & Jobs` + `Usage`).
  - `src/screens/workspace-stage/`: `WorkspaceSessionStage.tsx`, `MobileSourceControlDrawer.tsx` (`Changes | Commits`, Stage/Unstage/Commit, Hunk Diff Reviewer with `< Prev | Stage · Next >` & `Ask Agent`), `MobileTerminalAndFilesDrawer.tsx` (Live PTY Terminal with Virtual Keybar `Esc | Tab | Ctrl | Alt | Arrows | ^C` + Breadcrumb File Explorer).
  - `dist/`: Production bundle served by `custos-daemon` via `v1.mobile.bundle.{manifest,chunk}`.
