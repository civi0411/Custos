# Unified Workbench Data Architecture and OOP System Design

**Classification:** Authoritative Architecture Specification  
**Related Documents:** [Workbench Packages and Reusable Capabilities](on-demand-packs.md), [Data, Context & Memory Architecture](data-context-and-memory.md), [Monorepo Codebase Catalog](../development/codebase-architecture.md)

---

## 1. Architectural Separation: 5% Thin Sovereign Spine vs. 95% Specialized Workbench Data Pods

Custos rejects forcing heterogeneous domains (`Copilot`, `Coding`, `Research`, `Quant`) through one shared data engine. Instead, Custos separates a minimal **Thin Sovereign Spine** (`custos.db` + single ref-counted `<profile>/cas/`) from four self-contained, zero-coupling **Workbench Data Pods** so uninstalled or hibernated workbenches consume zero RAM and zero disk while active workbenches use optimal domain-native data structures.

```mermaid
flowchart TD
    SPINE["Thin Sovereign Spine (custos.db + profiles/<id>/cas/)<br/>ScopeEnvelope (Project/Workspace) · Tasks · Permits · Outbox<br/>blackboard_artifacts (HandoffCapsule) · artifact_lineage_edges · cas_blobs"]
    CAP["HandoffCapsule (urr://<pod>/<kind>/<id>#<sha256>)<br/>Self-Contained Markdown Digest <= 1KB · Verifier Seal · Optional CAS Projection"]
    POD_C["Coding Pod (pods/coding/)<br/>CSI1 Git-Blob AST/Symbol Index · CoW Turn Snapshots"]
    POD_R["Research Pod (pods/research/)<br/>SHA-256 Corpus Vault · Workspace Claims SQLite · RVI2 SQ8 Vector + Page FTS5"]
    POD_Q["Quant Pod (pods/quant/)<br/>QTS2 Monthly Columnar Strips · PIT As-Of AST · Fenced Ledger · RAM Price BTree"]
    POD_A["Copilot Pod (custos.db)<br/>Clean Markdown Notes · Human-Gated Temporal Memory · Branch-Safe conv_archive"]

    SPINE --> CAP
    CAP --> POD_C
    CAP --> POD_R
    CAP --> POD_Q
    CAP --> POD_A
```

1. **Zero-Coupling `HandoffCapsule` Exchange:** Cross-workbench delegation, Blackboard cards (`blackboard_artifacts`, strictly separated from user `notes`), and JSON-RPC responses exchange self-contained `HandoffCapsule` descriptors (`urr://<pod>/<kind>/<id>#<sha256>` + `summary_markdown <= 1KB` + `verifier_seal`) so Boss, Copilot, and UI remain readable even after a producer workbench hibernates or uninstalls.
2. **Per-Workbench Data Pods & Ref-Counted CAS:** Each workbench implements `WorkbenchDataPod` (`activate`, `hibernate`, `footprint`, `reclaim_rebuildable_indexes`, `on_scope_deleted`, `resolve_capsule`) backed by reusable stateless micro-mechanisms (`ScopedSqlitePool`, `AtomicFileWriter`, per-venue `ResilientFeedPipeline`) and a unified profile-local CAS (`<profile>/cas/` with `cas_blobs` ref-counting and True LRU eviction).

---

## 2. Ring 0 OOP Contracts and Domain Primitives

- **`WorkbenchModule` Composition:** Every vertical workbench implements `id()`, `pack()`, `storage_manifest()`, `data_port()`, and `register_skills()`. Adding a new workbench requires zero changes to `platform/engine` or `platform/contracts`.
- **`FixedDecimal`:** Deterministic 12-decimal fixed-point value (`i128` scaled by `10^12`) used for prices, quantities, fees, PnL, and exact monetary thresholds without IEEE-754 floating-point drift.
- **`BiTemporalWindow`:** Pairs domain validity time (`valid_at` / `period_end`) with public knowledge time (`available_at`), enforcing `available_at >= valid_at` via `DataInvariant` and gating point-in-time queries with `is_visible_at(as_of_ts)`.
- **`DatasetHandle` and `WorkbenchDataPort`:** Polymorphic metadata envelope and inspection interface enabling verified cross-workbench dataset handoffs. Optional `DatasetProvenance` keeps explicit consent, curation policy, selected record IDs/digests, verified source sessions, and paired eval/grader revisions while remaining readable for legacy sidecars.

---

## 3. Reusable Ring 1 Feed Resilience and Tamper-Evident Datasets

- **`ResilientFeedPipeline<K, V>` (`platform/integrations/src/protocols/resilient_feed.rs`):** Composes in-flight request coalescing with bounded TTL LRU caching, per-source sliding-window rate limiting, and per-venue circuit breaking.
- **`WorkbenchDatasetStore` (`platform/storage/src/artifacts/dataset_store.rs`):** Writes immutable workbench datasets and `CCF1` contiguous columnar frames (`ColumnarFrame`) via staged, no-overwrite publication, stamps SHA-256 digests into `DatasetHandle`, verifies byte integrity on read, manages rebuildable `CVI1` dense vector indexes (`DenseVectorIndex`) under `indexes/`, and reclaims all dataset and derived-index files when `purge_workbench_sqlite` runs. An exact replay returns the sealed handle; ID reuse with different payload or metadata is rejected. Plain JSONL and compressed Zstd JSONL have distinct format variants.

---

## 4. Specialist Workbench Data Realizations

| Workbench | Transactional Store | Bulk Dataset Tier | Rebuildable Index Tier | Domain Invariants |
|---|---|---|---|---|
| `assistant` | `custos.db` | None | SQLite `FTS5` | `Outbox` human permit & temporal `PersonalFact` |
| `coding` | `wb_coding.sqlite` | None | AST & Call-Graph cache | Git CoW worktree isolation & clean test gate |
| `research` | `wb_research.sqlite` | Immutable tabular datasets | Passage vector & `FTS5` index | 4-step ALCE citation entailment & dataset digest |
| `quant` | `wb_quant.sqlite` | Time-series & factor matrices | Ephemeral price-level index | 5-part `InstrumentKey`, `ClosedBarInvariant`, survivorship-free `UniverseSnapshot`, PIT `FundamentalSnapshot`, `PaperMode`/`LiveMode` phantom-typed `FixedDecimal` fenced ledger |

---

## 5. Five-Layer Mechanical Enforcement and Cluster Deployment Profiles

1. **Compile-Time Cluster Profiles & Type Safety:** `apps/daemon/Cargo.toml` exposes modular cluster presets (`cluster-core`, `cluster-coding`, `cluster-research`, `cluster-quant`, `cluster-full`), while `ClosedBarInvariant`, `NativeDataPortal`, `BiTemporalWindow`, `FixedDecimal`, and `PaperMode`/`LiveMode` phantom types reject invalid domain couplings at compile time.
2. **Database, Quota & Digest Constraints:** SQLite `CHECK (available_at >= period_end)` and `UNIQUE (venue, account_mode, client_order_id)` constraints reject lookahead timestamps and duplicate order events; `WorkbenchDatasetStore` enforces `WorkbenchStorageManifest::default_quota_bytes` (reclaiming rebuildable `indexes/` first) and verifies SHA-256 digests on read; `FsArtifactStore::enforce_quota_bytes_preserving` protects pinned `artifact_lineage` hashes; `packages.list_inventory` exposes 4-tier `sqlite_bytes`, `dataset_bytes`, `index_bytes`, and `quota_bytes`.
3. **OS Process Isolation, Cluster Control & Zero-Copy Worker Reads:** Sidecar workers run in isolated process groups (`setpgid(0)`, `kill_on_drop(true)`, `env_clear()`), read `CCF1`/`CVI1` files directly via read-only paths (`ccf1_path`/`cvi1_path`), and auto-reap on idle TTL (alongside `llama-server` sidecar idle eviction). Operators inspect placement/storage footprints via `v1.clusters.list` (`ClusterPlacement` + `ClusterFootprintSnapshot`) and hibernate active runtimes on demand via `v1.clusters.hibernate` without uninstalling data.
4. **Polymorphic Conformance, Context Overlays & Agent Integration:** `tests/contract/tests/workbench_conformance.rs` validates all registered `WorkbenchModule` implementations; `DomainPack::compile_domain_context` injects bounded (`<= 512` chars) live domain state overlays per active workbench; `EvidencePipeline::replace_pack_verifiers_shared` atomically removes verifiers on disable/uninstall; `ResearchPack` / `QuantPack` expose live repository-backed tools alongside `read_blackboard_artifact`, `dataset_list`, and `dataset_inspect` for cross-workbench URR `DatasetHandle` handoffs; Research supports FTS5 BM25 + `CVI1` Reciprocal Rank Fusion (`v1.research.index.search_hybrid`) with automatic claim-downgrade and review staleness cascades on source/anchor hash mutation; and `DaemonBroadcastEvent::DomainDataUpdated` drives live UI synchronization across workbenches.
5. **Automated CI & UI Bundle Gates:** `xtask check-boundaries`, `check_deps.sh`, `check_layering.sh`, `vite.config.ts` per-workbench chunk splitting (`wb-quant`, `wb-research`, `wb-coding`, `wb-bots`), and `tests/desktop/canvas-smoke.mjs` reject `lite`-profile dependency leaks, domain-layer I/O imports, files exceeding 600 LOC, and eager heavy UI asset imports.
