# Custos Mobile OOP Architecture & Dual-Path Transport

## 1. Overview

`Custos/apps/mobile` is a Universal Expo thin-client anchored to `custos-daemon`. All workspace state, persona orchestration, terminal sessions, and workbench approvals remain on the host daemon (`CallerScope::Mobile`).

## 2. 4-Layer OOP System Design

```mermaid
flowchart TB
    P["Presentation (app/ & src/home, src/presentation)"] --> A["Application (src/application/di/MobileContainer.ts)"]
    A --> D["Domain — Zero I/O (src/domain/{models,policies,ports})"]
    I["Infrastructure (src/infrastructure/{storage,theme}, src/transport/custos)"] -.->|"implements Ports"| D
    I -->|"LAN Direct HTTP/SSE"| DAEMON["custos-daemon (POST /api/rpc, SSE /api/events/global)"]
    I -->|"E2EE Relay WS"| CLOUD["custos-cloud (/ws/mobile <-> /ws/host, /v1/push)"]
    CLOUD <-->|"Outbound Tunnel (relay_client.rs)"| DAEMON
```

## 3. Core Invariants

1. **Zero-I/O Domain**: `src/domain/` (`CustosModels.ts`, `CustosPolicies.ts`, `CustosPorts.ts`) has zero React, Expo, network, or storage imports.
2. **Per-Device Pairing & Epoch Revocation**: `v1.pairing.*` issues single-use QR tickets (`custos://pair?...`) persisted in `mobile_pairing_state` and `mobile_paired_devices`. Revoking a device increments `authority_epoch` and invalidates its Bearer token immediately.
3. **Fail-Closed E2EE Relay**: `CustosRelayWsClient` refuses cleartext transmission when `requireE2ee` is enabled without an active `AsyncAeadCipher`.
4. **4-Workbench Coverage**: `MobileHomeGuardTab` surfaces Quant Kill-Switch (`v1.quant.kill_switch`), Coding Held Hooks (`v1.hooks.permission.*`), Assistant Outbox & Memory Proposals, and Research Experiment observation (`v1.experiment.observe`) while handling `pack_disabled` gracefully.

