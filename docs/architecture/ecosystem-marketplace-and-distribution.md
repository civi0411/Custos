# Ecosystem Hub, On-Demand Workbenches, and Pack Distribution

> [!IMPORTANT]
> Custos separates discovery, installation, profile enablement, UI loading, dependency readiness, job execution, and action authorization into seven distinct states. Installing, enabling, or switching to a workbench lens never grants ambient filesystem, database, or network authority; every physical side effect still passes through `AuthorityEngine`, `ExecutionPermit`, OS sandboxing, and `OutboxQueue`.

---

## 1. Distribution Philosophy and Seven-State Lifecycle Separation

Traditional agent plugin ecosystems conflate importing a package with trusting it to run arbitrary host code, open raw database handles, and inject every tool schema into every model turn. Custos enforces strict lifecycle separation across `platform/contracts/src/contributions/`, `platform/engine/src/components/`, and `platform/integrations/src/host/packages/`:

- **Base Shell by Default (`DistributionPreset::Base`):** A fresh Custos profile activates only the built-in **Copilot** (`assistant`, `PackageState::Builtin`) workbench. Heavy domain suites (**Coding**, **Research**, **Quant**) and external connectors activate strictly on demand (`DistributionPreset::{Developer, Research, Full}`).
- **Seven Distinct Lifecycle States:** Custos tracks (1) **`Discovered`** (`ComponentId` catalog/manifest visible), (2) **`Installed`** (SHA-256 verified via `StagedArtifact` into `PackageState::Installed`), (3) **`Enabled`** (`ComponentEnablement::Enabled` registered in `DomainPackRegistry` / `PackRegistry`), (4) **`UI Loaded`** (lazy frontend lens chunk mounted), (5) **`Dependency Ready`** (`EngineReadiness::Ready` for Python kernel, harness binary, or GPU target), (6) **`Job Running`** (active `Task`-bound `WorkbenchJob`), and (7) **`Action Authorized`** (exact `ActionIntent` matched an active `Grant` to mint a single-use `ExecutionPermit`). Neither installing a pack nor switching the active `WorkbenchLens` ever implicitly escalates `Grant` or `ExecutionPermit` authority.
- **Single-Writer Data Sovereignty (`INV-07`):** Extensions define domain schemas and migrations, but `custos-storage` remains the sole SQLite writer. No workbench worker, CLI harness, or MCP server ever opens a raw connection to the canonical SQLite WAL database.

```mermaid
flowchart TD
    Disc["1. Discovered<br/>ComponentId & PackageDistributionEnvelope"] --> Inst["2. Installed (SHA-256 Verified)<br/>StagedArtifact -> PackageState::Installed"]
    Inst --> Enab["3. Profile Enabled<br/>ComponentEnablement::Enabled (DomainPackRegistry)"]
    Enab --> UILoad["4. UI Loaded<br/>Lazy Workbench Lens Bundle Mounted"]
    UILoad --> Ready["5. Dependency Ready<br/>EngineReadiness::Ready (Python / Harness / Sandbox)"]
    Ready --> Job["6. Job Running<br/>Task-Bound WorkbenchJob Active"]
    Job --> Auth["7. Action Authorized<br/>Single-Use ExecutionPermit + OS Sandbox + Outbox"]
    Enab -->|"packages.disable (0 RAM / 0 Tokens)"| Dis["Hibernated<br/>ComponentEnablement::Disabled"]
    Dis -->|"packages.enable"| Enab
```

### Canonical Lifecycle State Types (`platform/contracts/src/contributions/packages/mod.rs`)

| Ring 0 Enum | Variants | Semantic Boundary |
| :--- | :--- | :--- |
| `DistributionPreset` | `Base`, `Developer`, `Research`, `Full` | Maps onboarding profiles to `[assistant]`, `[assistant, coding]`, `[assistant, research]`, or all four workbenches. |
| `PackageState` | `Builtin`, `Installed`, `PendingInstall`, `PendingRemove`, `Failed` | Tracks physical archive presence and staging transitions in `~/.custos/packages/`. |
| `ComponentEnablement` | `Enabled`, `Disabled` | Controls profile-level registration in `DomainPackRegistry` and prompt tool-schema disclosure. |
| `EngineReadiness` | `Missing`, `Incompatible(String)`, `Ready` | Attests whether underlying runtime binaries (such as Python or `bwrap`) match host OS requirements. |

---

## 2. Six Canonical Ecosystem Artifact Classes

The Custos Ecosystem Hub organizes installable and configurable capabilities into six typed artifact classes:

| Artifact Class | Primary Contracts & Registries | Physical Location / Wire Boundary | Authority & Isolation Model |
| :--- | :--- | :--- | :--- |
| **1. Workbenches** | `DomainPack`, `WorkbenchModule`, `DomainPackManifest`, `DomainPackRegistry`, `ModuleRegistry` | `workbenches/{assistant,coding,research,quant}` & `~/.custos/packages/{id}/{version}` | Ring 3 domain logic; zero direct I/O in domain models; host executes migrations and permits. |
| **2. Agent Harnesses & Local Models** | `AgentDriver`, `CliAgentAdapter`, `HeadlessArgs`, `StreamProtocol`, `LlamaCppBackend` | `platform/integrations/src/{harnesses,models}` + `data/harnesses.json` | Subprocesses isolated in `ProcessDropGuard` (`setpgid(0)`); local GGUF weights managed by GPU admission leases. |
| **3. Specialist Bot Templates** | `AgentPersonaProfile` (`role_tier = bot`), `WorkerRole`, `ExecutionTopology` | `personas` table (`0053_boss_and_bots.sql`) & pack `recipes/` | Scoped `default_workbench`, explicit `allowed_skills`, `read_only` flag, and bounded `default_budget_tokens`. |
| **4. Deterministic Verifiers & Domain Skills** | `PackVerifier`, `Skill`, `SkillCapabilityProfile`, `WriteTarget`, `TaintLevel` | `platform/engine/src/components/verifier.rs` & `execution/skills/` | Verifiers run isolated from worker prompts (`CompletionGate`); skills declare immutable `write_set` and `max_execution_ms`. |
| **5. MCP Servers & Protocol Connectors** | `McpFederationHub`, `McpClientTrait`, `McpToolGate`, `A2aCardRouter` | `platform/integrations/src/protocols/{mcp,a2a}/` | Federated `prefix__tool` namespace, progressive `mcp_search_tools`, `McpToolGate` permit check, sandboxed `McpAppSandboxFrame`. |
| **6. Remote Compute & Security Relays** | `ComputePort`, `ColabRelay`, `KaggleRelay`, `SshGpuFleetAdapter`, `CloudRuntime` | `platform/integrations/src/compute/` & `apps/cloud` | Scoped credential leases, SHA-256 checkpoint verification, zero-knowledge WebSocket NAT splicing. |

---

## 3. Symmetrical Five-Part Workbench Pack Layout

Every Ring 3 workbench adheres to an identical five-directory structure under `workbenches/<component_id>/`, validated in CI by `cargo run -p xtask -- validate-packs`:

| Directory / File | Required Contents | Validation & Runtime Consumer |
| :--- | :--- | :--- |
| `manifest/manifest.json` | `id`, `name`, `version`, `builtin`, `host_compatibility`, `capabilities`, `contributions` | Checked by `xtask validate-packs` against compiled `platform/integrations` descriptors. |
| `migrations/*.sql` | Ordered, idempotent domain SQL tables (`research_claims`, `quant_orders`, `assistant_drafts`) | SHA-256 checksummed by `platform/engine/src/components/migrations/mod.rs` and applied by host `SqliteStore`. |
| `recipes/*.json` | Declarative `WorkbenchJob` workflows and `WorkerRole` subagent topology templates (`T0..T6`) | Indexed by `DomainPackRegistry::list_all_jobs` and `list_all_roles`. |
| `schemas/*.json` | Strict JSON Schemas governing domain artifacts, synthesis proposals, and tool parameters | Enforced at tool dispatch and `UiSurfaceEnvelope` projection boundaries. |
| `src/lib.rs` | `WorkbenchModule`, `DomainPack`, `PackVerifier` completion oracles, and consumer-owned ports | Registered into `ModuleRegistry` and `DomainPackRegistry` upon `packages.enable`. |

### 3.1 `ContributionManifest` and `PackageDistributionEnvelope` Contracts
Each `manifest/manifest.json` binds the workbench's `id` (`ComponentId::validate`: `1..=64` chars matching `[a-z0-9_-]+`), semantic `version`, `host_compatibility` range, required Ring 1 capability descriptors (`workspace`, `terminal`, `notebook`, `compute`, `documents`, `local-inference`, `mcp`, `remote-agents`, `credentials`), and UI contribution slots:

```json
{
  "id": "research",
  "name": "Research",
  "version": "0.1.0",
  "description": "Literature synthesis, reproducible experiments, notebooks, and citation verification.",
  "builtin": false,
  "host_compatibility": ">=0.1.0",
  "capabilities": ["notebook", "documents"],
  "contributions": {
    "icon": "FlaskConical",
    "color": "#a78bfa",
    "shortcut": "Alt+3",
    "supported_tab_types": ["literature", "findings", "claims", "notebook", "runs", "training", "synthesis", "artifacts"],
    "panes": [
      { "id": "notebook", "title": "Notebook", "position": "main", "defaultWidth": "full" },
      { "id": "literature", "title": "Literature", "position": "main", "defaultWidth": "half" },
      { "id": "findings", "title": "Findings & Claims", "position": "main", "defaultWidth": "half" }
    ]
  }
}
```

For remote or air-gapped distribution, `PackageDistributionEnvelope` (`platform/contracts/src/contributions/ports.rs`) wraps the archive metadata with `package_id`, `component_id`, `version`, `publisher`, `channel`, `platform_target`, `artifact_digest` (`sha256:<hex>`), optional cryptographic `signature`, `min_host_version`, `max_host_version`, `dependencies`, and `contributions`.

At runtime, `ModuleRegistry` (`platform/engine/src/components/module.rs`) resolves canonical IDs and legacy aliases (`canonical_component_id`: `copilot -> assistant`, `engineering -> coding`), while `DomainPackRegistry` (`platform/engine/src/components/registry.rs`) indexes active `WorkbenchJob` specs, `WorkerRole` subagents, `PackVerifier` oracles, and `SupervisionProfile` hooks.

---

## 4. Cryptographic Staging, SHA-256 Verification and Promotion

Package packaging and installation enforce supply-chain integrity from build archive creation through staging promotion.

- **Deterministic Archive Creation:** `cargo run -p xtask -- package <workbench>` validates every capability reference against exported `platform/integrations` modules and emits `{wb}-{version}.tar.gz`, `{wb}-{version}-manifest.json`, and `{wb}-{version}.sha256` under `dist/workbenches/`.
- **Bounded Verified Transfer (`LocalPackageTransferAdapter`):** Implemented in `platform/integrations/src/host/packages/installer/mod.rs` over `PackageTransferPort` (`platform/contracts/src/contributions/ports.rs`).

```mermaid
sequenceDiagram
    participant Op as Operator (Hub UI / Deep-Link / CLI)
    participant Disp as LocalApiDispatcher (packages.install)
    participant Xfer as LocalPackageTransferAdapter
    participant Store as SqliteTaskStore & MigrationRunner
    participant Reg as ModuleRegistry & DomainPackRegistry

    Op->>Disp: packages.install (component_id, source_url, artifact_digest)
    Disp->>Store: Record PackageState::PendingInstall
    Disp->>Xfer: download_to_staging(source_url, component_id)
    Xfer->>Xfer: sanitize_name + validate_browser_url + enforce <= 150 MiB cap
    Xfer->>Xfer: Stream chunks into .staging/<id>-<uuid>.part & compute Sha256
    Xfer-->>Disp: StagedArtifact { staging_path, actual_digest, size_bytes }
    Disp->>Xfer: verify_staged(&staged, expected_digest)
    Note over Xfer: Reject with PackageError::DigestMismatch on SHA-256 discrepancy
    Disp->>Xfer: promote_staged -> ~/.custos/packages/{id}/{version}
    Note over Xfer: Reject PathTraversal ("..") and ForbiddenSymlink entries
    Disp->>Store: Verify migration SHA-256 checksums & commit PackageState::Installed
    Op->>Disp: packages.enable (component_id)
    Disp->>Reg: Register DomainPack + sync PackVerifier oracles
```

Every archive failure mode maps to an explicit typed `PackageError` (`DigestMismatch`, `SignatureInvalid`, `PathTraversal`, `ForbiddenSymlink`, `SizeExceeded`, `DiskFull`, `Cancelled`, `Validation`) and transitions the inventory row cleanly to `PackageState::Failed` without leaving partial executables in `~/.custos/packages/`.

---

## 5. Trust Rings, OS Sandboxes and Caller Scope Policy

Custos assigns every execution unit to an explicit trust ring and enforces hardware/OS containment proportional to risk:

| Trust Ring | Examples | Containment & Policy Enforcement |
| :--- | :--- | :--- |
| **Ring A: Trusted Host Control Plane** | `custos-daemon`, `AuthorityEngine`, `CompletionGate`, `SqliteStore` | In-process Rust with `#![forbid]`-grade error discipline; sole issuer of `ExecutionPermit` tokens. |
| **Ring B: First-Party Domain Packs** | `assistant`, `coding`, `research`, `quant` (`workbenches/*`) | Zero direct network/DB I/O in domain logic; side effects mediated via consumer-owned hexagonal ports (`PublicMarketFeedPort`, `LiteratureLookupPort`, `WorkspaceFilesPort`). |
| **Ring C: Local Sandboxed Workers & Harnesses** | `CliAgentAdapter`, `PythonKernelCoordinator`, `PackVerifier` scripts | Wrapped in `SeatbeltSandbox` (macOS) or `BubblewrapSandbox` (Linux) + `ProcessDropGuard` process-group `SIGKILL` on drop. |
| **Ring D: Untrusted External Tools & UI** | Third-party MCP servers, web fetches, `_meta.ui.resourceUri` frames | Outputs tagged `TaintLevel::Untrusted` (`taint_output = true`) so prompt injection cannot mutate system policy; MCP UI rendered inside locked-down `McpAppSandboxFrame`. |
| **Ring E: Remote Companion Surfaces** | Paired Mobile Companion (`CallerScope::Mobile`) | Filtered at RPC ingress by `METHOD_SPECS` (`MobileScopePolicy::Allowed` vs `MobileScopePolicy::OwnerOnly`). |

### OS Sandbox Enforcement (`SeatbeltSandbox` and `BubblewrapSandbox`)
Before executing sandboxed commands (`platform/integrations/src/sandbox/`), `verify_permit_binding` checks the cryptographic `Permit` against the `ActionIntent` digest:
- **macOS (`SeatbeltSandbox` in `sandbox/seatbelt/mod.rs`):** `generate_profile()` strips control and quote escape characters from `workspace_root` and emits a deny-by-default `sandbox-exec` S-expression profile:

```lisp
(version 1)
(deny default)
(allow process*)
(allow file-read*)
(allow file-write* (subpath "/Users/operator/.custos/worktrees/repo/cand-1"))
(deny network*)
```

- **Linux (`BubblewrapSandbox` in `sandbox/bubblewrap/mod.rs`):** `wrap_command()` constructs an unprivileged namespace container:

```bash
bwrap --ro-bind / / --dev /dev --proc /proc --tmpfs /tmp \
  --bind /home/operator/.custos/worktrees/repo/cand-1 /home/operator/.custos/worktrees/repo/cand-1 \
  --unshare-net -- <program> <args...>
```

- **Air-Gapped Assurance (`network_restricted = true`):** `platform/engine/src/authority/environment_gate.rs` verifies `assurance.network_restricted == true` before admitting air-gapped Quant backtest verifiers or untrusted evaluation scripts, preventing lookahead data exfiltration.

---

## 6. Deep-Link, Desktop Hub and CLI Lifecycle

### 6.1 `custos://hub/install/<id>` Deep-Link Flow
Clicking an install link in documentation or an organizational catalog invokes the registered Tauri deep-link URI `custos://hub/install/<component_id>`. Desktop Studio **never** performs silent background installation from a URI. Instead, it opens the Hub inspection sheet displaying the `PackageDistributionEnvelope` (`publisher`, `version`, `channel`, `artifact_digest`, required Ring 1 capabilities, and `SkillCapabilityProfile.write_set`), requiring an explicit local operator confirmation (`MobileScopePolicy::OwnerOnly`).

### 6.2 Local API and Headless CLI Package Operations
All surfaces manage extension inventory through the `packages.*` RPC family (`apps/daemon/src/application/packs/package_management.rs`):

```bash
# Inspect installed & available workbench packages
custos request packages.list_inventory

# Install an on-demand workbench from a verified local or HTTPS release envelope
custos request packages.install --params '{
  "component_id": "research",
  "version": "0.1.0",
  "source_url": "file:///Users/operator/Custos/dist/workbenches/research-0.1.0.tar.gz",
  "expected_digest": "sha256:<64-char-hex>"
}'

# Activate or hibernate a workbench dynamically with zero daemon restart
custos request packages.enable --params '{"component_id": "research"}'
custos request packages.disable --params '{"component_id": "research"}'
```

Note that in `sdk/protocol/src/local_api/method_specs.rs`, `packages.list_inventory` is marked `MobileScopePolicy::Allowed` so Mobile Companion can render active workbench lenses, whereas `packages.install`, `packages.enable`, and `packages.disable` default to `MobileScopePolicy::OwnerOnly`.

---

## 7. Canonical Data Preservation Across Hibernate, Uninstall and Purge

Custos strictly separates runtime binary lifecycle from user intellectual property:

| Lifecycle Action | Trigger | Binaries & Memory | Tool Schemas in Prompt | Canonical SQLite Rows, Notebooks & CAS Artifacts |
| :--- | :--- | :--- | :--- | :--- |
| **Hibernate** | `packages.disable` / Topic Preset | Unregistered from `DomainPackRegistry`; Python/PTY workers stopped (`0` RAM) | Omitted (`0` tokens) | **100% Preserved**; instant 1-click restoration via `packages.enable`. |
| **Uninstall** | `PackageTransferPort::remove_version` | Removes `~/.custos/packages/{id}/{version}` after active-lease drain | Omitted (`0` tokens) | **100% Preserved**; research claims, notebooks, tearsheets, and audit logs remain intact and exportable. |
| **Explicit Purge** | Owner-only scoped purge confirmation | Removed | Omitted (`0` tokens) | Selectively deletes previewed domain tables/blobs while retaining immutable `Outbox` audit provenance. |

---

## 8. Third-Party Extension Authoring Checklist

Before publishing a Workbench Pack, Domain Skill, or MCP Connector for Custos, verify all eight invariants:

1. **Valid `ComponentId` and 5-Part Layout:** Identifier matches `[a-z0-9_-]{1,64}` and provides `manifest/`, `migrations/`, `recipes/`, `schemas/`, and `src/`.
2. **Zero-I/O Domain Models (`INV-01`):** Pure domain structs and verifiers avoid raw `reqwest`, `rusqlite`, or unscoped `std::fs` calls; bind external I/O through consumer-owned ports in `custos-daemon`.
3. **Truthful `SkillCapabilityProfile`:** Declare every mutated resource in `write_set` (`WriteTarget::{filesystem, git_worktree, network}`), set `requires_permit = true` on mutations, and set `taint_output = true` (`TaintLevel::Untrusted`) on external reads.
4. **Independent `PackVerifier` Oracles (`INV-05`):** Register deterministic completion checks so `CompletionGate` validates real artifacts rather than trusting LLM prose.
5. **Checksummed Idempotent Migrations:** Keep domain tables inside `workbenches/<id>/migrations/` (never `platform/storage/migrations/`) so `xtask check-boundaries` verifies zero kernel-workbench schema leaks.
6. **Clean Hibernation Shutdown:** Implement resource release hooks so `packages.disable` drops worker processes and shared GPU leases cleanly.
7. **Archive Hygiene & SHA-256 Digest:** Package contains zero `..` relative segments or external symlinks, stays under `150 MiB`, and ships a matching `.sha256` digest.
8. **Quality Gate Pass:** Run `cargo run -p xtask -- validate-packs` and `cargo run -p xtask -- check-boundaries` with zero warnings.
