# Custos System Invariants & Enforcement Matrix

> **Classification:** Normative Reference Specification  
> **Source of Truth:** Authoritatively defined in [Custos Master Specification](../../Custos.md).  
> **Directory Index:** See [Custos Developer Reference](README.md).

Every component, interface, and execution path across the Custos workspace must strictly adhere to the 14 System Invariants and the 5 Golden Rules. These rules are non-negotiable and enforced through compile-time type bounds, static assertions, and automated runtime verifiers.

---

## 1. The 14 System Invariants

| Code | Invariant Name | Scope | Enforced By / Rule |
|---|---|---|---|
| **INV-01** | **Actor Attribution** | Persistence & State | Every state transition, schema mutation, or data alteration must record a concrete `ActorId` (`User`, `DaemonKernel`, `S2Planner`, `WorkerRun`). Anonymous mutations are strictly prohibited. |
| **INV-02** | **Boundary Invariance** | Authority & Kernel | Inference models (LLM/SLM) can never expand `Scope`, unflag `LocalOnly`, alter `ModelPin`, or increase `BudgetLimit`. Boundary changes require explicit human authorization. |
| **INV-03** | **Permit Requirement** | Capability Gateway | Any side effect interacting with the filesystem, process tree, or network mandates a valid, unexpired `ExecutionPermit` signed by the Trusted Kernel matching the exact `argument_digest`. |
| **INV-04** | **No Untrusted Policy** | Security & Taint | Data ingested from untrusted origins (external git repos, web scraping, email, MCP tool outputs) carries `Taint::Untrusted`. It can never be promoted to executable operational policy instructions. |
| **INV-05** | **Evidence-Backed Completion** | Completion Gate | A task criterion can only transition to `Pass` when backed by a verified, unexpired `EvidenceRecord` referencing an immutable CAS hash or verified test receipt. |
| **INV-06** | **Explicit Uncertainty** | State Machines | `Unknown`, `Stale`, and `Uncertain` are first-class, valid report states. Speculative success without verifiable proof is strictly forbidden. |
| **INV-07** | **No Phantom Distributed Atomicity** | Persistence & I/O | External side effects outside the SQLite transaction boundary cannot claim atomic guarantees. All I/O mutations must follow the Outbox / Receipt / Reconciliation protocol. |
| **INV-08** | **No Implicit Delegation** | A2A & Sub-tasks | Sub-task decomposition or agent-to-agent delegation never inherits the full capability set of the parent task. Authority delegation must always diminish in scope (`Delegation Diminishment`). |
| **INV-09** | **Audited Transports** | Model Hub | Every model inference attempt (`ModelAttempt`) must record its exact transport mechanism (`LocalInference`, `DirectVendorSdk`, `McpSamplingCallback`, `ProxyGateway`) with cost tracking or an explicit `CostUnknown` flag. |
| **INV-10** | **Single Model First-Class** | Orchestration | The system must function completely with a single baseline model. Multi-worker topologies (T2–T6) are only invoked when measurable value over baseline is established. |
| **INV-11** | **Real-Data (no simulated outputs) in Production** | Quality & Assurance | Mock implementations, stub state, and test doubles are strictly forbidden in production release binaries. All mock state must be shielded behind `#[cfg(any(test, feature = "test-support"))]`. |
| **INV-12** | **Process Group & Zombie Elimination** | Subprocess Lifecycle | External agent subprocesses must be assigned a unique process group (`setpgid(0)`) and killed with `SIGKILL` to `-pid` on drop, eliminating zombie/orphaned processes. |
| **INV-13** | **Task Batch Rollback on Failure** | Workflow & Handoff | Multi-task generation and review handoffs must execute atomically or via compensating transactions; any failure in the batch must roll back previously created tasks. |
| **INV-14** | **Partition Boundary Isolation** | Storage & Scalability | Attached SQLite partition databases must be guarded against SQL injection and detached cleanly on transaction closure or worker shutdown. |

---

## 2. The Five Golden Rules

```mermaid
graph TD
    S1["S1 Fast Fabric"] -- "Rule 1: Never signs Permits" --> AuthorityEngine["Authority Engine"]
    S2["S2 Deliberative Planner"] -- "Rule 2: Never marks Completion" --> CompletionGate["Completion Gate"]
    Human["User / Human"] -- "Rule 3: Never rewrites historical facts" --> EventLedger[("Immutable Event Ledger")]
    Meta["Offline Meta Engine"] -- "Rule 4: Never imposes runtime policy" --> PolicyStore["Production Policy Store"]
    OI["Orchestration Intelligence"] -- "Rule 5: Never expands Task Scope" --> TaskScope["Task Scope"]
```

1. **S1 never signs Permits:** The intuitive, fast-classification tier provides telemetry and heuristics; it possesses zero authority to issue side-effect execution permits.
2. **S2 never marks Completion:** The deliberative planning model proposes outcomes and supplies candidate evidence; only the Kernel's `CompletionGate` possesses authority to mark a criterion or task as `Succeeded`.
3. **Humans never rewrite history:** The append-only event ledger is strictly immutable. Human corrections are applied exclusively via compensating transactions.
4. **Meta Engine never imposes runtime policy autonomously:** The offline analysis pipeline produces optimization proposals (`PolicyProposal`); promotion to active runtime policy requires explicit developer approval.
5. **Orchestration Intelligence never expands Task Scope:** Planning snapshots and dynamic DAGs may narrow execution boundaries, but can never expand the user-granted scope without human interaction.

---

## 3. Enforcement & Verification Matrix

| Invariant | Static / Compile-Time Mechanism | Runtime Enforcement Point | Automated Test Fixture |
|---|---|---|---|
| **INV-01** | `ActorId` required field on `TaskEvent` & commands | `custos-storage` transactional hook | `tests/e2e/tests/daemon_process_slice.rs` & `platform/storage` tests |
| **INV-02** | Immutable contract struct fields; missing mutator methods | `custos-engine::authority::AuthorityEngine::reconcile_scope()` | `platform/contracts` authority boundary & `tests/testkit/tests/vertical_slice.rs` |
| **INV-03** | Private constructor on `ExecutionPermit`; signed cryptographic token | `custos-engine::execution::CapabilityGateway::execute()` | `tests/e2e/tests/controlled_effects_proof_closure.rs` |
| **INV-04** | Rust type system taint wrapper `Tainted<T>` | `custos-engine::authority::TaintTrackingEngine::verify_clean()` | `platform/contracts` taint policy tests & `tests/testkit/` |
| **INV-05** | Typed `EvidenceRecord` enum with CAS digest link | `custos-engine::evidence::CompletionGate::evaluate_criteria()` | `tests/e2e/tests/controlled_effects_proof_closure.rs` |
| **INV-06** | Enum variants `TaskStatus::Uncertain`, `EvidenceStatus::Unknown` | State machine transition validator | `tests/e2e/tests/daemon_process_slice.rs` & `oi_persistence_crash.rs` |
| **INV-07** | Outbox pattern implementation in `custos-storage` (`platform/storage`) | Crash recovery daemon reconciliation pass | `tests/e2e/tests/durable_effects_spine_slice.rs` & `platform/storage` tests |
| **INV-08** | Diminishment invariant check in `IBCT::create_child()` | `A2AHub::validate_delegation()` | `platform/integrations/src/protocols/a2a` & `platform/contracts` tests |
| **INV-09** | Exhaustive enum `InferenceTransport` on `ModelAttempt` | `custos-integrations::models::ModelHub::dispatch()` | `tests/contract/tests/provider_conformance.rs` & `tests/e2e/tests/execution_spine_slice.rs` |
| **INV-10** | T1 single-worker topology test suite | OI Engine routing fallback check | `tests/e2e/tests/oi_topologies_slice.rs` |
| **INV-11** | Conditional compilation `#[cfg(any(test, feature = "test-support"))]` | Release build verification (`cargo check --release -p custos-daemon`) & boundary gates | `platform/integrations/src/harnesses/adapter.rs` & `cargo xtask check-boundaries` |
| **INV-12** | `process_group(0)` & `ProcessDropGuard` with `libc::kill` | Process drop destructor hook | `platform/integrations/src/harnesses/stream/process.rs` unit tests |
| **INV-13** | Compensating transaction loop in `create_task_batch` | Handoff coordinator error handler | `apps/daemon/src/application/research/reviews/handoff.rs` tests |
| **INV-14** | `attach_partition` & `detach_partition` identifier validation | SQLite ATTACH/DETACH execution guard | `platform/storage/src/connection.rs` unit tests |
