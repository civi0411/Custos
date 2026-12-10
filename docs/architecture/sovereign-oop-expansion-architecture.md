# Sovereign Clean-OOP Expansion Architecture (Gateway, Context, Judgment & Zero-Trust)

> **Master Specification:** [`../../Custos.md`](../../Custos.md) · **Physical Catalog:** [`../development/codebase-architecture.md`](../development/codebase-architecture.md)

This specification defines the clean-room, Rust-first, zero-bloat OOP extensions across Rings 0–4 of Custos without adding new Cargo crates or external workspace dependencies.

---

## 1. Hexagonal Contracts and Design Patterns (Rings 0–3)

```mermaid
flowchart TD
    Ring4["Ring 4: Daemon /v1/* + /mcp + Identity | custos start (9 agents) | Desktop & Mobile"]
    Ring3["Ring 3: Workbenches (data_port, Research Audit & OCR, SFT/DPO Curation)"]
    Ring2["Ring 2: Epoch Compactor | convarchive_ Recall | TypedJudgment | BotCircuitBreaker"]
    Ring1["Ring 1: HealingModelProviderDecorator | OffloadPlacementPlanner | SnapshottingFileDecorator | NetGuard | WindowsJobSandbox | UnslothExecutionDriver"]
    Ring0["Ring 0 (Zero-I/O): DelegationExecutionProof | TypedDecisionRequest | FileSnapshotRef | HardwareFitEstimate | SkillDocument"]

    Ring4 --> Ring3
    Ring4 --> Ring2
    Ring3 --> Ring0
    Ring2 --> Ring0
    Ring1 --> Ring0
    Ring4 --> Ring1
```

### Nine Composed Subsystems
1. **Tool-Call Healing & 5-Path `-ot` Offload Planning (`platform/integrations/src/models/`):**
   - `HealingModelProviderDecorator<P: ModelPort>` heals malformed local/GGUF tool-call syntax (`<tool_call>`, `<function=...>`, `<|tool_call>call:...`, `[TOOL_CALLS]`, DeepSeek fullwidth, GLM `<arg_key>`) with 5 prompt-injection/false-positive defenses (thinking-span bisect, CommonMark fence masking, execution-class markerless block, balanced-brace stack, 64 KiB stream cap) plus bounded KV-preserving retry nudges.
   - `OffloadPlacementPlanner` computes 5-path 256-cell-aligned KV-cache bytes (`GQA`, `SWA`, `MLA`, `Hybrid Mamba`, `q8_0`/`q4_0`), plans `-ot` FFN/MoE weight spilling while keeping KV cache GPU-resident, and drives LRU shortfall slot eviction.
2. **Standards-Compliant `/v1/*` Gateway, Inbound `/mcp` & `custos start <agent>` (`apps/daemon`, `apps/cli`):**
   - Exposes `/v1/models`, `/v1/chat/completions`, `/v1/messages`, `/v1/responses`, `/v1/embeddings`, `/v1/systemone`, and browser-Origin-rejected `POST /mcp` + `custos mcp serve` gated by SHA-256 `sk-custos-...` keys and `ExecutionPermit`.
   - Open/Closed `AgentBridgeStrategy` supports `claude`, `codex`, `opencode`, `openclaw`, `hermes`, `pi`, `dsh`, `vibe`, and `vscode` in non-destructive overlay and `--as-subagent`/`--auto-route` modes with self-healing fallback circuit breakers.
3. **Anti-Hallucination `DelegationExecutionProof` & Worker Schema Trimming (`platform/contracts`, `apps/daemon`):**
   - Appends kernel-verified `files_touched`, `last_command`, `exit_code`, redacted output tail, `verifier_receipts`, and contradiction warnings to every `delegate_to_bot` / `spawn_worker` return payload, while trimming small-context worker schemas to permitted workbench tools.
4. **Epoch KV-Cache Compaction, `convarchive_` Recall & Dual-Table RRF `mcp_search_tools` (`platform/engine`, `platform/storage`, `apps/daemon`):**
   - `EpochCheckpointCompactor` preserves prompt prefixes via sticky cuts, `<carried_forward>` atomic opening-pair preservation, and `>= 1024`-char tool-argument elision.
   - `ArchivedConversationMemoryDecorator` indexes evicted turns into `convarchive_<session_id>` with live-branch contiguity verification and two-ended identifier-filtered recall (`search_conversation`).
   - `DualTableMcpRanker` triggers progressive disclosure on `tools.len() > 12` or `schema_tokens > 10%` of context, preloading up to 8 active session tools and fusing name + description FTS5 rankings via RRF (`k = 60`).
5. **`SKILL.md` AgentSkills Registry, `@skill` Pre-Injection, Safe `AGENTS.md` & Conflict-Safe CAS Rewind (`platform/storage`, `platform/integrations`, `apps/daemon`):**
   - `v1.skills.{list,read,save,toggle}` discovers `SKILL.md` files, injects CommonMark-safe `@skill-name` mentions (`<= 32 KiB`), anchors `O_NOFOLLOW`/`nlink == 1` workspace `AGENTS.md`, and wraps `WorkspaceFilesPort` with `SnapshottingFileDecorator` (`FsArtifactStore` + `session_file_snapshots`) for conflict-aware undoable `v1.sessions.rewind`.
6. **`TypedJudgmentPort` (`SystemOne`) & Durable Research Synthesis Audit / Hybrid PDF OCR (`platform/contracts`, `platform/integrations`, `workbenches/research`, `apps/daemon`):**
   - Extends `JudgmentPort` with calibrated multi-question `Noul`, `Choice` (normalized Shannon entropy confidence), and `Score` evaluation over `/v1/systemone` or structured fallback.
   - Adds Dual-CAS (`plan_revision + plan_hash`) research plan approval, pre-report synthesis audit stripping ungrounded claims, interior-80% scanned PDF OCR routing, and lease-based incremental linked-folder sync.
7. **External Transcript Importer, Declarative Data Recipes, SFT/Race-DPO Curation & `UnslothExecutionDriver` (`platform/integrations`, `workbenches/*`, `apps/daemon`):**
   - Imports local Claude Code, Codex (revert-aware), and Cursor transcripts under Custos-Wins idempotent marks; wires `WorkbenchDatasetStore` into `ResearchModule::data_port()` and `QuantModule::data_port()`; runs strict JSON/CommonMark/SQL/citation recipe validators; exports `CompletionGate`-verified active-branch SFT and candidate-race Winner-vs-Loser DPO datasets with 13-gram decontamination; and dispatches `FrozenTrainingRecipe` via `UnslothExecutionDriver` (`ExecutionTargetPort`).
8. **Zero-Trust Security Perimeter (`platform/integrations`, `apps/daemon`, `apps/desktop/native`):**
   - Adds `GET /api/auth/identity?nonce=...` HMAC loopback proof, TOCTOU-free direct-dial `NetGuard` blocking private/loopback/metadata IPs (wired into Tauri child webviews), HMAC native path leases, hardened macOS Seatbelt / Linux Bubblewrap / Windows Job-Object sandboxes, and staged atomic package swap.
9. **Mobile Companion Parity & Statistical Quality Gates (`apps/mobile`, `xtask`):**
   - Brings cursor-fenced `watchLiveRun`, 1-tap Rewind & Candidate Integrate, coalesced `v1.governance.snapshot` triage, hardware/gateway status, and `DelegationExecutionProof` cards to Mobile, plus `cargo xtask check-supply-chain` and 3-gate Null-Control `cargo xtask bench-rungs`.
10. **Sidecar-First Local Model Stack, Neural Embeddings, Vision `--mmproj` & Interactive UX (`platform/integrations`, `apps/daemon`, `apps/desktop`, `apps/mobile`, `apps/cli`):**
    - Elevates process-isolated `llama-server` (`ManagedLlamaSidecarPool`) as the default GGUF execution engine (`--parallel N --kv-unified`, `-ot`, `-ctk/-ctv`, `--slot-save-path`, `--spec-type ngram-mod`, `--mmproj`, `--api-key-file` `0600`), fixes pure-offline `v1.llm.status` + Specialist Bot `native:*` routing, enables streaming tool-call healing + dynamic model-scoped context budgets, adds `LocalEmbeddingPort` (`CompositeLocalEmbedder`), zero-copy 6-source local model discovery (Ollama manifests/blobs, HF cache, LM Studio, oMLX, Exports), resumable Hugging Face GGUF hub downloads, and unifies interactive Desktop/Mobile/CLI local-model controls (`ModelQuickConfigView`, `ModelMemoryBar`, `PromptQueueStack`, `MessageTimingPill`, Mobile `HostLocalModelsCard`, and `custos models`).
