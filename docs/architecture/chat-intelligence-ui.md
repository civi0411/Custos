# Universal Chat Intelligence UI Architecture

> **Classification:** Authoritative Topic Architecture Specification
> **Source of Truth:** Synchronized with [`../../Custos.md`](../../Custos.md) and [`../development/codebase-architecture.md`](../development/codebase-architecture.md).

## 1. Purpose & Design Principle

Custos delivers a unified, interactive **Chat Intelligence UI** across all execution channels without requiring models to author raw HTML or JSX:

- **Cloud LLMs** (Anthropic, OpenAI, Gemini, DeepSeek, OpenRouter, etc.)
- **Local Models (3B–32B+)** (Ollama, LM Studio, in-process `llama.cpp` GGUF, Apple Silicon MLX)
- **Local CLI Agents** (Claude Code, Codex CLI, OpenCode, Goose, Gemini CLI via ACP JSON-RPC)
- **MCP Servers** (local and remote tools plus `ui://` MCP Apps)
- **Room 1 (`Workspaces`) and Room 2 (`Boss & Bots`)** sharing one turn renderer and live run store

## 2. Canonical Contracts (Ring 0 — `custos-contracts`)

- **`platform/contracts/src/inference/ui_surface.rs`**: Zero-I/O value objects `UiSurfaceEnvelope`, `UiSurfacePayload` (flat local-model-safe variants: `DataTable`, `MetricGrid`, `Checklist`, `Chart`, `CodeDiff`, `JsonTree`, `McpApp`, `ArtifactRef`), `SurfaceSource`, `SurfaceTaint`, and `StructuredOutputSpec` (`JsonObject`, `JsonSchema`).
- **`ProviderRequest.response_format`**: Optional backwards-compatible `Option<StructuredOutputSpec>` mapped to provider-native constrained decoding (OpenAI `response_format`, Responses `text.format`, Ollama `format` with `repeat_penalty = 1.0`, Google `responseSchema`, `llama.cpp` `json_schema` + `LlamaSampler::grammar`).
- **`ToolDefinition`**: Preserves optional `output_schema` and `ui_resource_uri` (`_meta.ui.resourceUri`) across MCP federation.
- **`LiveRunSnapshot.ui_surfaces`**: Bounded (`<= 32` surfaces per run) projection alongside `activities` (`tool_input`, `tool_output`, `reasoning_summary`, `approval_request`, `question`).

## 3. Deterministic Projection & CAS Spillover (Ring 2 — `custos-engine`)

- **`platform/engine/src/orchestration/surface_projector.rs`**: Deterministically projects structured tool outputs (diffs, backtests, tabular results, `present_ui` calls, and MCP tools carrying `ui_resource_uri`) into `UiSurfaceEnvelope` prior to LLM prompt truncation.
- **Artifact Spillover:** Surfaces `<= 16 KiB` stream inline via SSE (`kind = "ui_surface"`); larger payloads spill to `CasArtifactStore` and emit `UiSurfacePayload::ArtifactRef` for lazy client hydration via `v1.artifacts.get`.

## 4. Adapter Parity (Ring 1 — `custos-integrations`)

- **Local Inference:** `NativeLocalModelAdapter::stream()` forwards `req.tools`, `Thinking`, and `ToolRequest`; `sidecar/chat.rs` forwards `tools` + `response_format` and parses `delta.tool_calls`; `llamacpp` wires `OpenAIChatTemplateParams.json_schema` and `LlamaSampler::grammar`.
- **ACP Harnesses:** `StreamProtocol::AcpJsonRpc` + `harnesses/stream/acp.rs` (`AcpStdioSession` using `agent-client-protocol`) pipes `stdin`/`stdout` for `session/update` and interactive `session/request_permission`.
- **MCP Apps:** `StdioProcess` advertises `io.modelcontextprotocol/ui`; `McpFederationHub` preserves `_meta.ui.resourceUri` and exposes `read_federated_resource` via `v1.mcp.resources.read`.

## 5. Frontend OOP Registry & Security Boundaries (Ring 4 — `apps/desktop/ui`)

- **`src/architecture/chatIntelligenceRegistry.ts`**: Singleton `ChatIntelligenceRegistry` class mirroring `WorkbenchRegistry`, eliminating duplicated activity classifiers across Room 1 and Room 2.
- **Shared Presenter (`src/components/chat/intelligence/IntelligenceTurnView.tsx`)**: Consumed by both `ConversationMessageRow` and `BotRoomChat`, driven by `scopedLiveRunStore`.
- **Trust & Sandbox Invariants:**
  - All approval, permit, and question gates render inside `SecuritySurface` (`data-security-surface="locked"`).
  - All declarative widgets reuse existing Custos viewers (`TabularDataViewer`, `StructuredDataViewer`, `DiffViewerCanvas`, `CandlestickChart`, `BotDelegationRow`, `BossIntelligenceStrip`) wrapped in `ErrorBoundary`.
  - MCP Apps `ui://` iframes enforce `sandbox="allow-scripts"` without `allow-same-origin` and communicate only via an origin-checked JSON-RPC `postMessage` bridge.
