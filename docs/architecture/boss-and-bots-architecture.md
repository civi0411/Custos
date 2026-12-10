# 2-Tier `Boss` & `Specialist Bots` Architecture

> **Master Specification:** [`../../Custos.md`](../../Custos.md) · **Architecture Index:** [`README.md`](README.md)

Custos Team (`/bots`) separates **central coordination** from **customizable specialization** using two clear tiers:

## 1. Fixed Boss (`Snowy Owl Boss`)

- **Singleton & Fixed:** Every Custos workspace has exactly **one permanent Chief of Staff** (`persona_id: "boss"`). It cannot be deleted and is always available to accept high-level goals.
- **Role:** Breaks multi-step objectives into scoped tasks, routes work to the Specialist Bots you have created across active Workbenches, maintains the **Shared Room Board** (pinned deliverables & test receipts), and surfaces sensitive actions in the **Team Approval Queue**.

## 2. Unlimited Custom Specialist Bots

- **Created on Demand:** Specialist Bots are **not a fixed preset list**. Users can start from built-in templates or click **`+ New Specialist Bot`** to create as many custom Bots as their workflow requires.
- **Per-Bot Configuration:**
  - **Identity & Avatar:** Custom name, role, instructions, and any of **16 built-in mascots**, color badges, and outfits.
  - **Workbench Scope:** Bound to a specific Workbench (`Copilot`, `Coding`, `Research`, or `Quant`).
  - **Model & Autonomy:** Preferred AI model (or inherit active model) and autonomy ceiling (`Ask before changes`, `Low / Read-only`, etc.).
  - **Explicit Capabilities:** Toggle exact allowed capabilities (`Read files`, `Edit files`, `Run commands`, `Run verifiers`, `Network / HTTP`) plus `Require Approval for Mutations` and `Allow Mobile Dispatch`.
- **Least-Privilege Guarantee:** Every Bot operates under strict capability diminishment — no Bot can execute mutations or external actions without a verified single-use `ExecutionPermit`.

## 3. Bounded Group Rooms (`@mention` Collaboration)

- Users can optionally open multi-bot **Group Rooms** where Boss and selected Specialist Bots collaborate via `@mention`.
- **Hard 3-Turn Handoff Cap (`max_handoff_depth = 3`):** Bot-to-bot handoffs stop automatically after 3 hops to eliminate infinite loops and wasted tokens, returning control to the user with clear approval cards.
- **Shared Room Board:** Important outputs (diffs, test receipts, research summaries, risk verdicts) are pinned to the top bar of the room so key artifacts never get buried in chat history.
