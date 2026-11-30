# Custos Mobile OOP Architecture & Physical Core/UI Separation

> **Status:** Active (`apps/mobile/{core,ui,app}`) — mirrors `apps/desktop/{native,ui}`.

## 1. Physical Layer Separation

`Custos/apps/mobile` enforces a strict physical boundary between pure TypeScript OOP business logic and thin Universal Expo UI:

- **`apps/mobile/core/` (Zero-UI, Zero-React, Zero-Expo):**
  - `domain/`: Topic-bounded entities, policies, and ports (`pairing/`, `workbenches/`, `personas/`, `workspace/`, `transport/`).
  - `application/`: `MobileCoreContainer` (single composition root) + 6 topic services (`PairingService`, `GuardService`, `PersonaService`, `WorkspaceService`, `AutomationService`, `TelemetryService`).
  - `infrastructure/`: `CustosDirectRpcTransport` (HTTP `POST /api/rpc` + SSE `/api/events/global` + `CommandIdPolicy`), `WebVaultAdapter`.
- **`apps/mobile/ui/` (Thin Universal Expo Presentation):**
  - `design-system/`: `CustosTokens.ts` (Midnight Obsidian / JetBlack tokens).
  - `providers/`: `MobileCoreProvider.tsx` (React Context + TanStack Query SSE invalidation).
  - `features/`: `feed/`, `guard/`, `personas/`, `workspaces/`, `automations/`, `pairing/`, `settings/`.
- **`apps/mobile/app/`:** Thin Expo Router entry routes (`_layout.tsx`, `_layout.web.tsx`, `index.tsx`).

## 2. End-to-End Daemon Closure

1. **Pairing Pre-Auth:** `v1.pairing.exchange` bypasses pre-auth IPC token checks using single-use `offer_id` + `exchange_secret`.
2. **4-Workbench Guard:** Coding (`v1.hooks.permission.*`), Quant (`v1.quant.kill_switch` with 2-step confirmation), Assistant Outbox (`approve` -> `dispatch`), Memory Proposals (`{ proposals }` + `{ accept }`), Research (`v1.experiment.list`).
3. **Real Host & Automation Controls:** `v1.automation.jobs.toggle`, `v1.stats.summary`, and working Reconnect / Disconnect / Forget Host on both Web and Native.
