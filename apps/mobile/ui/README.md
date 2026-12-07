# Custos Mobile (`apps/mobile`)

Companion web & Expo mobile client for `custos-daemon`, organized into two clean workspaces:

- `apps/mobile/native/core/` — Zero-UI OOP domain, application services (`PairingService`, `TriageService`, `TeamService`, `SessionService`, `WorkPulseService`, `SourceControlService`, `TerminalAndOpsService`, `SetupAndSettingsService`), and `CustosDirectRpcTransport` (`CallerScope::Mobile`).
- `apps/mobile/ui/` — Spatial Pocket Command Center UI (Warm Obsidian `#171716` & Warm Paper `#faf9f6`) with 16 original Custos Owl & Woodland mascots, served both via Vite (`dist/` embedded/served by `custos-daemon`) and Expo Router (`index.js` + `app/`).

## Commands

Run from `apps/mobile/ui`:

```bash
npm run dev       # Local Vite dev server on :1421
npm run build     # TypeScript check + production dist/ bundle
npm test          # Vitest unit & service behavior suite
npm run lint      # oxlint static analysis
```

Smoke invariants (from repo root):

```bash
node tests/mobile/mobile-smoke.mjs
```
