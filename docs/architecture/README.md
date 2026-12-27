# Custos Architecture Index — 10 Core Areas

[Kiến trúc chốt của bốn workbench, Boss, Bot, SuperAgent và Delta](sade-platform-decisions.md).

[Điều phối nhiều harness, kiểm chứng kết quả và thiết kế song song theo từng workbench](parallel-agent-workbenches.md).

> **Master Specification:** [`../../Custos.md`](../../Custos.md) · **Docs Hub:** [`../README.md`](../README.md) · **Developer Guide:** [`../development/README.md`](../development/README.md) · **Reference:** [`../reference/README.md`](../reference/README.md)

[Kiến trúc hợp nhất Custos SADE](custos-unified-architecture.md) tổng hợp sơ đồ từ Kernel đến Studio, hiện trạng triển khai và thứ tự refactor.

Every subsystem, invariant, and interaction contract in Custos is organized into **10 clear architecture areas**.

```mermaid
flowchart TD
    UI["Desktop Studio & Mobile 2.0 (Tauri v2 · React 19 · Tailwind v4)<br/>Work (/studio) · Team (/bots) · Supervision (/dashboard)"] --> API["Local HTTP · SSE · JSON-RPC · MCP"]
    API --> Daemon["custos-daemon (Local Server & Composition Root)"]
    Daemon --> Eng["platform/engine (Core Engine)<br/>Task Runtime · Permission Gate · Verification Gate · Routing"]
    Daemon --> Int["platform/integrations (Adapters)<br/>AI Providers · OS Sandboxes · Terminal · Git Worktrees"]
    Daemon --> Sto["platform/storage (Persistence)<br/>Single-Writer SQLite · Content Store · Local Memory"]
    Daemon --> WB["workbenches/*<br/>Copilot · Coding · Research · Quant"]
    Eng --> C["platform/contracts (Pure Core Types · No I/O)"]
    Int --> C
    Sto --> C
    WB --> C
```

---

### 1. System Overview, Collaboration & Modular Workbenches
| Document | Focus |
| :--- | :--- |
| [`ecosystem-overview-and-surfaces.md`](ecosystem-overview-and-surfaces.md) | Complete system overview: core principles, layered crate structure, 3 Rooms x 4 Workbenches, Fixed Boss + Custom Bots, and connected surfaces. |
| [`sade-agent-system-design.md`](sade-agent-system-design.md) | Supervised agent system contracts, agent roles, and modular workbench boundaries. |
| [`sade-design-and-supervision.md`](sade-design-and-supervision.md) | Coordination between fast routing, deep planning, and explicit human supervision. |
| [`sade-foundations.md`](sade-foundations.md) | Shared supervised execution runtime reused across all domain workbenches. |
| [`sade-agent-lake-ecosystem.md`](sade-agent-lake-ecosystem.md) | Shared event bus and unified resource descriptors across agents. |
| [`workbench-lenses.md`](workbench-lenses.md) | Dedicated UI views for **Copilot · Coding · Research · Quant** workbenches. |
| [`ecosystem-marketplace-and-distribution.md`](ecosystem-marketplace-and-distribution.md) | Add-on catalog taxonomy, package contracts, install lifecycle, trust levels, and safe uninstall behavior. |
| [`on-demand-packs.md`](on-demand-packs.md) | On-demand workbench installation, activation, and hibernation lifecycle. |
| [`sovereign-oop-expansion-architecture.md`](sovereign-oop-expansion-architecture.md) | Clean-OOP Ring 0–4 expansion: Tool-Call Healing, `-ot` Offload Planner, `/v1/*` + `/mcp` Gateway, `custos start`, `DelegationExecutionProof`, Epoch KV-Cache + `convarchive_`, `SKILL.md` + CAS Rewind, `TypedJudgmentPort`, SFT/DPO Curation, Zero-Trust `NetGuard`, and `xtask` supply-chain/bench gates. |

### 2. Task Runtime, State Machines & Workspace Binding
| Document | Focus |
| :--- | :--- |
| [`kernel-and-task-lifecycle.md`](kernel-and-task-lifecycle.md) | Durable task state machine, `TaskContract`, revisions, and resumable `ContinuationPacket`. |
| [`run-lifecycle.md`](run-lifecycle.md) | `Run` / `WorkerRun` lifecycle, optimistic concurrency, and crash-safe recovery. |
| [`domain-ownership.md`](domain-ownership.md) | Zero-I/O purity in `platform/contracts` and strict dependency boundaries across crates. |
| [`workspace-binding-rules.md`](workspace-binding-rules.md) | Physical Git worktree binding and concurrent write isolation. |

### 3. Permissions, Security & Execution Gateway
| Document | Focus |
| :--- | :--- |
| [`authority-and-capability-gateway.md`](authority-and-capability-gateway.md) | Scopes, grants, action proposals (`ActionIntent`), single-use permits (`ExecutionPermit`), and two-phase approval checks. |
| [`security-and-threat-defense.md`](security-and-threat-defense.md) | Prompt-injection defense, untrusted-input tainting (`Tainted<T>`), and OS sandboxing (Seatbelt / Bubblewrap). |
| [`capability-catalog-and-skills.md`](capability-catalog-and-skills.md) | Typed capability manifests and dynamic skill discovery. |

### 4. Governed Agent Loop & Process Lifecycle
| Document | Focus |
| :--- | :--- |
| [`governed-agent-loop.md`](governed-agent-loop.md) | `SupervisedAgentRunner`, output size limits, and automatic child-process cleanup (`ProcessDropGuard`). |
| [`agent-environment.md`](agent-environment.md) | Local agent execution environment assurance levels and verification gates (`ENV-01..ENV-07`). |
| [`notebook-kernel-binding.md`](notebook-kernel-binding.md) | Scoped Jupyter kernel binding, cell versioning, and reactive output invalidation. |

### 5. Verification Engine & Completion Gate
| Document | Focus |
| :--- | :--- |
| [`evidence-and-completion-gate.md`](evidence-and-completion-gate.md) | Independent verifiers, SHA-256 content-addressed evidence, and strict `CompletionGate`. |
| [`supervised-experiment-execution-and-recovery.md`](supervised-experiment-execution-and-recovery.md) | Scientific and ML experiment supervision, checkpoints, and accurate failure reporting. |

### 6. Task Routing & Execution Orchestration
| Document | Focus |
| :--- | :--- |
| [`measured-orchestration-intelligence.md`](measured-orchestration-intelligence.md) | Cost/quality model routing, pricing catalog, execution topologies, and zero-token fast-path filtering. |
| [`cognitive-fabric-and-orchestration.md`](cognitive-fabric-and-orchestration.md) | Fast-path routing vs. deliberative planning and incremental replanning. |

### 7. Storage, Command Deduplication & Local Memory
| Document | Focus |
| :--- | :--- |
| [`runtime-efficiency-and-hibernation.md`](runtime-efficiency-and-hibernation.md) | Zero-idle SSE updates, cached repository maps, progressive MCP tool search, 10-minute process hibernation, and storage quotas. |
| [`command-ledger.md`](command-ledger.md) | Append-only command log for idempotent replay and crash recovery. |
| [`data-context-and-memory.md`](data-context-and-memory.md) | Three-tier local memory model and single-writer SQLite persistence. |

### 8. Local & Remote GPU Compute
| Document | Focus |
| :--- | :--- |
| [`compute-relay-and-heterogeneous-failover.md`](compute-relay-and-heterogeneous-failover.md) | Remote compute relay, failover fencing, and credential re-validation. |
| [`gpu-training-and-inference-coexistence.md`](gpu-training-and-inference-coexistence.md) | On-demand VRAM reservation and training/inference coexistence. |
| [`gpu-workload-admission-and-coordination.md`](gpu-workload-admission-and-coordination.md) | GPU admission control and queue fairness. |
| [`remote-compute-colab-kaggle.md`](remote-compute-colab-kaggle.md) | Google Colab & Kaggle remote execution adapters. |
| [`remote-compute-external-gpu.md`](remote-compute-external-gpu.md) | External SSH and cloud GPU pod relay adapters. |
| [`training-studio-checkpoint-continuity.md`](training-studio-checkpoint-continuity.md) | Resumable training checkpoints across runs. |

### 9. Domain Workbenches & Team Coordination
| Document | Focus |
| :--- | :--- |
| [`domain-packs-and-workflows.md`](domain-packs-and-workflows.md) | Workbench module contracts and cross-workbench workflows. |
| [`research-workbench-blueprint.md`](research-workbench-blueprint.md) | Research Workbench: studies, local PDFs, verified claims, Python notebooks, and synthesis. |
| [`quant-workbench.md`](quant-workbench.md) | Quant Workbench: Alpha Studio, backtest tearsheets, risk/overfitting audits, and paper execution. |
| [`quant-domain-models.md`](quant-domain-models.md) & [`quant-pack.md`](quant-pack.md) | Quant domain schemas and offline point-in-time backtest rules. |
| [`boss-and-bots-architecture.md`](boss-and-bots-architecture.md) | **Team (`/bots`)**: 1 fixed `Boss` coordinator + unlimited custom `Specialist Bots` + bounded 3-turn group `Rooms`. |

### 10. Desktop Shell, Protocols & Mobile
| Document | Focus |
| :--- | :--- |
| [`desktop-core-interaction-map.md`](desktop-core-interaction-map.md) | 3 Rooms (`Work · Team · Supervision`), TopBar, Left Sidebar, and Workspace Lifecycle. |
| [`agent-workspace-and-ui.md`](agent-workspace-and-ui.md) | Desktop UI architecture, design tokens, and canvas pane contracts. |
| [`chat-intelligence-ui.md`](chat-intelligence-ui.md) | Structured chat surfaces, approval cards, and tool-call views. |
| [`protocol-and-connectivity-hubs.md`](protocol-and-connectivity-hubs.md) | Local JSON-RPC/SSE API, MCP servers, and agent-to-agent protocols. |
| [`provider-and-adapter-boundaries.md`](provider-and-adapter-boundaries.md) | AI model provider adapters and credential isolation. |
| [`mobile-oop-architecture.md`](mobile-oop-architecture.md) | Mobile companion architecture and write-restricted `CallerScope::Mobile`. |
| [`upstream-parity-and-release-operations.md`](upstream-parity-and-release-operations.md) | Release verification and upgrade recovery operations. |
