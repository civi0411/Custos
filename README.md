<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/banner-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/banner.png">
  <img alt="Custos — A calm, local-first home for your work and AI team" src="docs/assets/banner.png" width="760">
</picture>

<br />

[![GitHub Stars](https://img.shields.io/github/stars/civi0411/Custos?style=flat&label=%E2%98%85%20Stars&color=d97706)](https://github.com/civi0411/Custos)
[![Platforms](https://img.shields.io/badge/macOS%20%7C%20Windows%20%7C%20Linux%20%7C%20Mobile-3b82f6?style=flat)](#getting-started)
[![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL--3.0-10b981?style=flat)](LICENSE)

<sub><strong>English</strong> · <a href="docs/i18n/README.vi.md">Tiếng Việt</a> · <a href="docs/i18n/README.de.md">Deutsch</a> · <a href="docs/i18n/README.zh.md">中文</a> · <a href="docs/i18n/README.ja.md">日本語</a> · <a href="docs/i18n/README.ko.md">한국어</a> · <a href="docs/i18n/README.es.md">Español</a></sub>

<h3>A calm, local-first studio where your work stays yours—and AI earns your trust.</h3>

<p>
  Work across writing, engineering, research, and quantitative analysis from one focused desktop and mobile companion.<br />
  Connect the AI models you already use, delegate to an organized team, and keep final approval on every meaningful action.
</p>

<p>
  <a href="#philosophy"><strong>Philosophy</strong></a> &nbsp;·&nbsp;
  <a href="#workbenches"><strong>Workbenches</strong></a> &nbsp;·&nbsp;
  <a href="#team"><strong>Boss &amp; Bots</strong></a> &nbsp;·&nbsp;
  <a href="#walkthrough"><strong>Feature Walkthrough</strong></a> &nbsp;·&nbsp;
  <a href="#supported-agents"><strong>Supported Agents</strong></a> &nbsp;·&nbsp;
  <a href="#supported-ai"><strong>AI Models</strong></a> &nbsp;·&nbsp;
  <a href="#getting-started"><strong>Getting Started</strong></a>
</p>

<picture>
  <source srcset="docs/assets/readme-features/hero-overview.webp" type="image/webp" />
  <img src="docs/assets/readme-features/hero-overview.poster.jpg" alt="Custos Studio — calm workspace, coordinated Boss &amp; Bots team, and mobile sign-off" width="940" />
</picture>

</div>

---

<a id="philosophy"></a>

## Why Custos Exists

Most AI tools force an uncomfortable trade-off: ephemeral chat windows that forget your context the moment you close a tab, or over-eager autonomous agents that rewrite files, send half-finished messages, and drain your machine in the background without ever checking in.

**Custos**—Latin for *guardian*—is built on a quieter premise: **AI should work inside your home, respect your boundaries, and prove its work before you sign off.**

- **Your memory lives on your drive.** Notes, documents, code, citations, and task history stay locally on your own computer—never locked inside transient browser threads.
- **Drafts before decisions.** Agents prepare real changes—clean code diffs, tested patches, cited research briefs, or staged messages—and pause calmly in your inbox until you choose what lands.
- **Calm by design.** Creating, coordinating a team, and reviewing approvals live in separate spaces, so noisy agent chatter never buries your actual work.
- **Light on your machine.** Specialized tools stay quiet when you aren't using them, waking instantly when opened and resting silently when closed.

---

<a id="workbenches"></a>

## Four Focused Workbenches

Custos adapts to the kind of thinking you are doing right now. All four workbenches sit one click apart at the top of the window—**Copilot** is ready out of the box, while **Coding**, **Research**, and **Quant** activate automatically when present or download in one click the moment you open them.

<table>
<tr>
<td width="25%" align="center" valign="top">
  <img src="apps/desktop/ui/public/assets/owl-copilot.png" alt="Copilot" width="52" /><br />
  <strong>Copilot</strong><br />
  <sub>Everyday Assistant</sub>
  <p align="left"><sub>Organize daily priorities, keep long-term Markdown notes on your drive, run gentle morning routines, and stage replies safely in your Outbox before sending.</sub></p>
</td>
<td width="25%" align="center" valign="top">
  <img src="apps/desktop/ui/public/assets/owl-coding.png" alt="Coding" width="52" /><br />
  <strong>Coding</strong><br />
  <sub>Software Craft</sub>
  <p align="left"><sub>Let models explore changes in isolated branches without touching your main code, race multiple approaches in parallel, and review diffs alongside passing tests.</sub></p>
</td>
<td width="25%" align="center" valign="top">
  <img src="apps/desktop/ui/public/assets/owl-research.png" alt="Research" width="52" /><br />
  <strong>Research</strong><br />
  <sub>Evidence &amp; Synthesis</sub>
  <p align="left"><sub>Synthesize dense PDFs without invented references—every claim links straight back to the highlighted page and passage, backed by local Python notebooks.</sub></p>
</td>
<td width="25%" align="center" valign="top">
  <img src="apps/desktop/ui/public/assets/owl-quant.png" alt="Quant" width="52" /><br />
  <strong>Quant</strong><br />
  <sub>Disciplined Strategy Testing</sub>
  <p align="left"><sub>Discover alpha signals, replay history point-in-time without look-ahead bias, measure overfitting probability before trusting results, and pause risk in a single click.</sub></p>
</td>
</tr>
</table>

---

<a id="team"></a>

## One Chief of Staff, Unlimited Specialists

Instead of prompting ten disconnected assistants and stitching their answers together by hand, Custos gives you a clear chain of command:

- **Snowy Owl Boss (Fixed Coordinator)** — Your single permanent Chief of Staff. Share a goal in plain language; Boss breaks it into concrete steps, assigns the right specialists, maintains a shared board of finished deliverables, and brings decisions back to you.
- **Custom Specialist Bots (Created for Your Workflow)** — Never boxed into a static roster. Create as many Bots as your work demands—choosing each Bot's role, domain workbench, preferred AI model, personal boundaries, and mascot from 16 illustrated companions.
- **Orderly Group Collaboration** — When Bots collaborate on a shared thread, structured turn limits keep conversations concise and focused so they reach a result instead of talking in circles.
- **Stay Connected Away From Your Desk** — Pair **Custos Mobile** in five seconds with a QR scan to check on active repositories, follow live agent progress, inspect diffs or terminals, and approve waiting steps from your phone.

<table>
<tr>
<td colspan="6" valign="middle">
  <img src="apps/desktop/ui/public/custos-mascots/snowy-owl.webp" alt="Snowy Owl Boss" width="64" align="left" hspace="14" />
  <strong>Snowy Owl Boss</strong> &nbsp;<code>CHIEF OF STAFF</code><br />
  <sub>One calm point of contact · Turns broad goals into clear plans, coordinates the Specialist Bots you create, curates deliverables on the Shared Board, and never skips your sign-off.</sub>
</td>
</tr>
<tr>
<td width="16%" align="center" valign="top">
  <img src="apps/desktop/ui/public/custos-mascots/red-panda.webp" alt="Red Panda" width="54" /><br />
  <strong>Red Panda</strong><br />
  <sub>Copilot Starter</sub><br />
  <sub>Briefs &amp; Outbox</sub>
</td>
<td width="16%" align="center" valign="top">
  <img src="apps/desktop/ui/public/custos-mascots/barn-owl.webp" alt="Barn Owl" width="54" /><br />
  <strong>Barn Owl</strong><br />
  <sub>Coding Starter</sub><br />
  <sub>Code review &amp; tests</sub>
</td>
<td width="16%" align="center" valign="top">
  <img src="apps/desktop/ui/public/custos-mascots/red-fox.webp" alt="Red Fox" width="54" /><br />
  <strong>Red Fox</strong><br />
  <sub>Coding Starter</sub><br />
  <sub>Debugging &amp; triage</sub>
</td>
<td width="16%" align="center" valign="top">
  <img src="apps/desktop/ui/public/custos-mascots/star-shiba.webp" alt="Star Shiba" width="54" /><br />
  <strong>Star Shiba</strong><br />
  <sub>Research Starter</sub><br />
  <sub>Source scouting</sub>
</td>
<td width="16%" align="center" valign="top">
  <img src="apps/desktop/ui/public/custos-mascots/amethyst-owl.webp" alt="Amethyst Owl" width="54" /><br />
  <strong>Amethyst Owl</strong><br />
  <sub>Research Starter</sub><br />
  <sub>Cross-study synthesis</sub>
</td>
<td width="16%" align="center" valign="top">
  <img src="apps/desktop/ui/public/custos-mascots/pine-bear.webp" alt="Pine Bear" width="54" /><br />
  <strong>Pine Bear</strong><br />
  <sub>Quant Starter</sub><br />
  <sub>Risk &amp; guardrails</sub>
</td>
</tr>
</table>

<sub><em>Six starter examples shown above—shape unlimited Specialist Bots tailored to your own projects, models, and permissions.</em></sub>

---

<a id="walkthrough"></a>

## Feature Walkthrough

<table>
<tr>
<td width="50%" valign="top">
  <img src="docs/assets/readme-features/boss-and-bots.webp" alt="Snowy Owl Boss delegating subtasks to specialist Bots" width="100%" /><br /><br />
  <strong>Coordinated Delegation Across Your Team</strong><br />
  <sub>Brief Boss once; watch work split cleanly across specialists with a shared board for every artifact.</sub>
</td>
<td width="50%" valign="top">
  <img src="docs/assets/readme-features/work-room.webp" alt="Custos Work space with clean editor and side-by-side draft diff" width="100%" /><br /><br />
  <strong>Focused Canvas Without Chat Clutter</strong><br />
  <sub>Read, write, and review side-by-side revisions in a quiet workspace built for deep attention.</sub>
</td>
</tr>
<tr>
<td width="50%" valign="top">
  <img src="docs/assets/readme-features/approvals-proof.webp" alt="Custos Supervision inbox with plain-language permission cards" width="100%" /><br /><br />
  <strong>Plain-Language Approvals &amp; Evidence</strong><br />
  <sub>Every sensitive step pauses with a clear summary of affected files and test results before running.</sub>
</td>
<td width="50%" valign="top">
  <img src="docs/assets/readme-features/mobile-companion.webp" alt="Custos Mobile QR pairing, Host Mirror, and 1-tap approvals" width="100%" /><br /><br />
  <strong>Custos Mobile Companion</strong><br />
  <sub>Mirror your host workspace, check GitHub branches and pull requests, and sign off in a single tap from anywhere.</sub>
</td>
</tr>
<tr>
<td width="50%" valign="top">
  <img src="docs/assets/readme-features/coding-race.webp" alt="AI agents racing in isolated Git worktrees" width="100%" /><br /><br />
  <strong>Compare Multiple Solutions Side by Side</strong><br />
  <sub>Run Claude, Codex, and Gemini on isolated copies of your repo and keep only the cleanest verified change.</sub>
</td>
<td width="50%" valign="top">
  <img src="docs/assets/readme-features/coding-diff.webp" alt="Unified diff beside passing test output" width="100%" /><br /><br />
  <strong>Visual Diffs Backed by Real Tests</strong><br />
  <sub>Inspect every changed line alongside live test output before merging anything into your main branch.</sub>
</td>
</tr>
<tr>
<td width="50%" valign="top">
  <img src="docs/assets/readme-features/research-citations.webp" alt="Research synthesis citation jumping to exact PDF page" width="100%" /><br /><br />
  <strong>Citations Anchored to the Original Page</strong><br />
  <sub>Click any claim in a research brief to jump directly to the highlighted paragraph in the source PDF.</sub>
</td>
<td width="50%" valign="top">
  <img src="docs/assets/readme-features/quant-backtest.webp" alt="Quant equity curve with zero-lookahead verification" width="100%" /><br /><br />
  <strong>Honest Simulation &amp; Instant Risk Pause</strong><br />
  <sub>Test strategies point-in-time without future data leaks, check overfitting odds, and pause execution in one click.</sub>
</td>
</tr>
</table>

---

<a id="supported-agents"></a>

## Supported Agents

Works with **any CLI agent**—**45 built-in harnesses** plus governed MCP &amp; KV-cache bridges via `custos start <agent>`.

<p>
  <a href="https://docs.anthropic.com/en/docs/claude-code"><kbd><img src="apps/desktop/ui/public/assets/provider-logo/anthropic.jpg" alt="Claude Code" width="16" valign="middle" /> Claude Code</kbd></a> &nbsp;
  <a href="https://github.com/openai/codex"><kbd><img src="apps/desktop/ui/public/assets/provider-logo/openai.jpg" alt="Codex" width="16" valign="middle" /> Codex</kbd></a> &nbsp;
  <a href="https://github.com/google-gemini/gemini-cli"><kbd><img src="apps/desktop/ui/public/assets/provider-logo/gemini.jpg" alt="Gemini CLI" width="16" valign="middle" /> Gemini CLI</kbd></a> &nbsp;
  <a href="https://docs.github.com/en/copilot/how-tos/set-up/install-copilot-cli"><kbd><img src="apps/desktop/ui/public/assets/provider-logo/github-copilot.jpg" alt="GitHub Copilot" width="16" valign="middle" /> GitHub Copilot</kbd></a> &nbsp;
  <a href="https://deepseek-harness.github.io/deepseek-harness/"><kbd><img src="apps/desktop/ui/public/assets/provider-logo/deepseek.jpg" alt="DeepSeek Harness" width="16" valign="middle" /> DeepSeek Harness</kbd></a> &nbsp;
  <a href="https://cursor.com/cli"><kbd>Cursor</kbd></a> &nbsp;
  <a href="https://opencode.ai/docs/cli/"><kbd>OpenCode</kbd></a> &nbsp;
  <a href="https://hermes-agent.nousresearch.com/docs/"><kbd>Hermes</kbd></a> &nbsp;
  <a href="https://pi.dev"><kbd>Pi</kbd></a> &nbsp;
  <a href="https://aider.chat/"><kbd>Aider</kbd></a> &nbsp;
  <a href="https://docs.cline.bot/cline-cli/overview"><kbd>Cline</kbd></a> &nbsp;
  <a href="https://ampcode.com/manual#install"><kbd>Amp</kbd></a> &nbsp;
  <a href="https://devin.ai/cli"><kbd>Devin</kbd></a> &nbsp;
  <a href="https://docs.factory.ai/cli/getting-started/quickstart"><kbd>Droid</kbd></a> &nbsp;
  <a href="https://kiro.dev/"><kbd>Kiro</kbd></a> &nbsp;
  <kbd>OpenClaw</kbd> &nbsp;
  <a href="platform/integrations/data/harnesses.json"><kbd>+ 45 Harnesses &amp; Any CLI</kbd></a>
</p>

---

<a id="supported-ai"></a>

## Bring Any AI Model

Models are **auto-discovered live** from every connected account or endpoint—with **multi-account OAuth pooling**, quota failover, and **hardware-fit local GGUF** sizing offline.

<p>
  <a href="https://docs.anthropic.com/"><kbd><img src="apps/desktop/ui/public/assets/provider-logo/anthropic.jpg" alt="Anthropic" width="16" valign="middle" /> Anthropic (OAuth &amp; API)</kbd></a> &nbsp;
  <a href="https://platform.openai.com/"><kbd><img src="apps/desktop/ui/public/assets/provider-logo/openai.jpg" alt="OpenAI" width="16" valign="middle" /> OpenAI / Codex (OAuth &amp; API)</kbd></a> &nbsp;
  <a href="https://ai.google.dev/"><kbd><img src="apps/desktop/ui/public/assets/provider-logo/gemini.jpg" alt="Google Gemini" width="16" valign="middle" /> Google · Gemini · Vertex (OAuth &amp; API)</kbd></a> &nbsp;
  <a href="https://github.com/features/copilot"><kbd><img src="apps/desktop/ui/public/assets/provider-logo/github-copilot.jpg" alt="GitHub Copilot" width="16" valign="middle" /> GitHub Copilot</kbd></a> &nbsp;
  <a href="https://www.deepseek.com/"><kbd><img src="apps/desktop/ui/public/assets/provider-logo/deepseek.jpg" alt="DeepSeek" width="16" valign="middle" /> DeepSeek</kbd></a> &nbsp;
  <a href="https://openrouter.ai/"><kbd>OpenRouter</kbd></a> &nbsp;
  <a href="https://groq.com/"><kbd>Groq · Cerebras · Together · Mistral</kbd></a> &nbsp;
  <a href="https://github.com/ggml-org/llama.cpp"><kbd>llama.cpp / GGUF (Offline)</kbd></a> &nbsp;
  <a href="https://ollama.com/"><kbd>Ollama (Offline)</kbd></a> &nbsp;
  <kbd>+ 20 Gateways &amp; Custom OpenAI-Compatible APIs</kbd>
</p>

---

<a id="getting-started"></a>

## Getting Started

Run Custos locally from source (requires **Rust** and **Node.js 20+**):

```bash
# 1. Start the local Custos engine
cargo run -p custos-daemon

# 2. Launch Desktop Studio
npm --prefix apps/desktop/ui install
npm --prefix apps/desktop/ui run dev

# 3. (Optional) Launch Mobile Companion
npm --prefix apps/mobile/ui install
npm --prefix apps/mobile/ui run dev
```

---

## Documentation

Explore guides, architectural design, and developer references in **[docs/](docs/README.md)**:

- **[Product &amp; Surfaces Overview](docs/architecture/ecosystem-overview-and-surfaces.md)** — Desktop Studio, Mobile Companion, CLI, Website, and the four Workbenches.
- **[Architecture &amp; Safety Model](docs/architecture/README.md)** — How durable tasks, permission gates, Boss &amp; Bots, and verification fit together.
- **[Efficiency &amp; Hibernation](docs/architecture/runtime-efficiency-and-hibernation.md)** — How isolated workbenches stay at zero idle overhead.
- **[CLI, SDK &amp; MCP Guide](docs/development/cli-sdk-and-mcp-guide.md)** — Automating workspaces from your terminal or connecting custom MCP tools.
- **[Technical Specification](Custos.md)** — Complete engineering specification for contributors.

<details>
<summary><strong>For Contributors: Architecture Diagram, Repository Layout &amp; Checks</strong></summary>

<br />

```mermaid
flowchart TD
    UI["Desktop Studio &amp; Mobile Companion (Tauri v2 · React 19 · Tailwind v4)"] --> API["Local HTTP · SSE · JSON-RPC · MCP"]
    API --> Daemon["custos-daemon (Local Runtime &amp; Composition Root)"]
    Daemon --> Eng["platform/engine (Task Runtime · Permission Gate · Verification · Routing)"]
    Daemon --> Int["platform/integrations (AI Providers · Sandboxes · Terminal · Git Worktrees)"]
    Daemon --> Sto["platform/storage (Single-Writer SQLite · Content Store · Local Memory)"]
    Daemon --> WB["workbenches/* (Copilot · Coding · Research · Quant)"]
    Eng --> C["platform/contracts (Pure Core Types)"]
    Int --> C
    Sto --> C
    WB --> C
```

```text
Custos/
├── platform/        # Core layers: contracts, continuity-core, storage, integrations, engine
├── workbenches/     # Domain modules: assistant (Copilot), coding, research, quant
├── sdk/             # JSON-RPC protocol & Rust client
├── apps/
│   ├── daemon/      # Local runtime server
│   ├── desktop/     # Tauri v2 host & React UI
│   ├── mobile/      # Mobile companion UI
│   ├── website/     # Product showcase & docs site
│   ├── cli/         # Terminal interface
│   └── cloud/       # Optional sync & relay services
├── tests/           # Contract, e2e, and UI smoke suites
├── xtask/           # Layer-boundary & complexity checks
└── docs/            # Guides, architecture specs & localized READMEs
```

```bash
cargo run -p xtask -- check-boundaries
cargo test -p custos-daemon
npm --prefix apps/desktop/ui run build
node --test tests/desktop/canvas-smoke.mjs tests/desktop/stage-architecture.test.mjs
node --test tests/mobile/mobile-smoke.mjs
```

</details>

---

## License

Custos is free and open source under the **[GNU AGPL-3.0 License](LICENSE)**.
