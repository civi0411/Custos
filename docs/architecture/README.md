# Custos Architecture Index — 10 Thematic Pillars

> **Source of Truth:** [`../../Custos.md`](../../Custos.md) · **Docs Hub:** [`../README.md`](../README.md) · **Developer Hub:** [`../development/README.md`](../development/README.md) · **Reference:** [`../reference/README.md`](../reference/README.md)

Every subsystem, invariant, and interaction contract in Custos is organized into **10 architectural themes**.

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

### Theme 1: SADE Vision, Agent Lake & Modular Workbenches
| Document | Focus |
| :--- | :--- |
| [`sade-agent-system-design.md`](sade-agent-system-design.md) | SADE system contract, 5 meanings of "agent", and modular workbench boundaries. |
| [`sade-design-and-supervision.md`](sade-design-and-supervision.md) | Trilateral coordination across S1 heuristics, S2 planning, and sovereign human oversight. |
| [`sade-foundations.md`](sade-foundations.md) | Extraction of the generic supervised execution kernel across domain workbenches. |
| [`sade-agent-lake-ecosystem.md`](sade-agent-lake-ecosystem.md) | Living Commons event bus and URR descriptors. |
| [`workbench-lenses.md`](workbench-lenses.md) | Presentation separation across **Copilot · Coding · Research · Quant** lenses. |
| [`on-demand-packs.md`](on-demand-packs.md) | On-demand Workbench installation & activation lifecycle. |

### Theme 2: Task Kernel, State Machines & Workspace Binding
| Document | Focus |
| :--- | :--- |
| [`kernel-and-task-lifecycle.md`](kernel-and-task-lifecycle.md) | Durable Task FSM, `TaskContract`, revisions, and `ContinuationPacket`. |
| [`run-lifecycle.md`](run-lifecycle.md) | `Run` / `WorkerRun` lifecycle, optimistic concurrency, and `Uncertain` recovery. |
| [`domain-ownership.md`](domain-ownership.md) | Ring 0 purity in `platform/contracts` (zero I/O) and zero-kernel-leak boundaries. |
| [`workspace-binding-rules.md`](workspace-binding-rules.md) | Physical Git worktree binding and concurrent write isolation. |

### Theme 3: Authority Engine, Security & Capability Gateway
| Document | Focus |
| :--- | :--- |
| [`authority-and-capability-gateway.md`](authority-and-capability-gateway.md) | `Scope`, `Grant`, `ActionIntent`, `ExecutionPermit`, and two-phase mediation. |
| [`security-and-threat-defense.md`](security-and-threat-defense.md) | Anti-Confused-Deputy defense, `Tainted<T>`, and OS sandboxing (Seatbelt / Bubblewrap). |
| [`capability-catalog-and-skills.md`](capability-catalog-and-skills.md) | Typed capability manifests and dynamic skill discovery. |

### Theme 4: Governed Agent Loop & Process Lifecycle
| Document | Focus |
| :--- | :--- |
| [`governed-agent-loop.md`](governed-agent-loop.md) | `SupervisedAgentRunner`, streaming output caps, and `ProcessDropGuard` zombie prevention. |
| [`agent-environment.md`](agent-environment.md) | Agent Execution Environment (AEE) assurance tiers and gates `ENV-01..ENV-07`. |
| [`notebook-kernel-binding.md`](notebook-kernel-binding.md) | Scoped Jupyter kernel binding, cell versioning, and reactive output invalidation. |

### Theme 5: Evidence Engine & Completion Gate
| Document | Focus |
| :--- | :--- |
| [`evidence-and-completion-gate.md`](evidence-and-completion-gate.md) | Verifier isolation, immutable CAS digests, and unbypassable `CompletionGate`. |
| [`supervised-experiment-execution-and-recovery.md`](supervised-experiment-execution-and-recovery.md) | Scientific/ML experiment supervision, checkpoints, and honest failure reporting. |

### Theme 6: Measured Orchestration Intelligence (OI)
| Document | Focus |
| :--- | :--- |
| [`measured-orchestration-intelligence.md`](measured-orchestration-intelligence.md) | Pareto selector, real pricing catalog, topologies `T0–T6`, and 0-token `FastPathFilter`. |
| [`cognitive-fabric-and-orchestration.md`](cognitive-fabric-and-orchestration.md) | S1/S2 coordination and delta replanning with settled-node preservation. |

### Theme 7: Storage, Ledger & Memory
| Document | Focus |
| :--- | :--- |
| [`command-ledger.md`](command-ledger.md) | Append-only command ledger and idempotent reconciliation. |
| [`data-context-and-memory.md`](data-context-and-memory.md) | 3-tier memory model and single-writer SQLite WAL persistence. |

### Theme 8: Heterogeneous Compute & GPU Relay
| Document | Focus |
| :--- | :--- |
| [`compute-relay-and-heterogeneous-failover.md`](compute-relay-and-heterogeneous-failover.md) | Compute relay, failover fencing, and remote credential re-validation. |
| [`gpu-training-and-inference-coexistence.md`](gpu-training-and-inference-coexistence.md) | On-demand VRAM reservation and inference/training coexistence. |
| [`gpu-workload-admission-and-coordination.md`](gpu-workload-admission-and-coordination.md) | GPU admission controller and queue fairness. |
| [`remote-compute-colab-kaggle.md`](remote-compute-colab-kaggle.md) | Colab & Kaggle remote execution adapters. |
| [`remote-compute-external-gpu.md`](remote-compute-external-gpu.md) | External SSH/GPU pod relay adapters. |
| [`training-studio-checkpoint-continuity.md`](training-studio-checkpoint-continuity.md) | Resumable training checkpoints across runs. |

### Theme 9: Vertical Workbenches & Team Coordination
| Document | Focus |
| :--- | :--- |
| [`domain-packs-and-workflows.md`](domain-packs-and-workflows.md) | Pack contracts and cross-workbench workflows. |
| [`research-workbench-blueprint.md`](research-workbench-blueprint.md) | Research Workbench: studies, literature, claims, notebooks, and synthesis. |
| [`quant-workbench.md`](quant-workbench.md) | Quant Workbench: Alpha Studio, tearsheets, risk audits, and execution. |
| [`quant-domain-models.md`](quant-domain-models.md) & [`quant-pack.md`](quant-pack.md) | Quant domain schemas and air-gapped backtest pack contracts. |
| [`boss-and-bots-architecture.md`](boss-and-bots-architecture.md) | **Team (`/bots`)**: Singleton `Boss` + on-demand `Bots` + opt-in `Rooms` scoped to installed Workbenches. |

### Theme 10: Desktop Shell, Protocols & Mobile
| Document | Focus |
| :--- | :--- |
| [`desktop-core-interaction-map.md`](desktop-core-interaction-map.md) | 3 Rooms (`Work · Team · Supervision`), TopBar, Left Sidebar, and 4-level Workspace Lifecycle. |
| [`agent-workspace-and-ui.md`](agent-workspace-and-ui.md) | Desktop UI architecture, design tokens, and canvas pane contracts. |
| [`chat-intelligence-ui.md`](chat-intelligence-ui.md) | Universal Chat Intelligence surfaces, approvals, and tool-call projections. |
| [`protocol-and-connectivity-hubs.md`](protocol-and-connectivity-hubs.md) | Local JSON-RPC/SSE API, MCP federation, and A2A connectivity. |
| [`provider-and-adapter-boundaries.md`](provider-and-adapter-boundaries.md) | Model provider codecs and adapter isolation. |
| [`mobile-oop-architecture.md`](mobile-oop-architecture.md) | Mobile companion OOP architecture and write-restricted `CallerScope::Mobile`. |
| [`upstream-parity-and-release-operations.md`](upstream-parity-and-release-operations.md) | Release verification and upstream parity tracking. |
