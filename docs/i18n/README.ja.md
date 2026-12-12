<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/banner-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="../assets/banner.png">
  <img alt="Custos — ローカルファーストで落ち着いた作業と AI チームのスタジオ" src="../assets/banner.png" width="760">
</picture>

<br />

[![GitHub Stars](https://img.shields.io/github/stars/civi0411/Custos?style=flat&label=%E2%98%85%20Stars&color=d97706)](https://github.com/civi0411/Custos)
[![Platforms](https://img.shields.io/badge/macOS%20%7C%20Windows%20%7C%20Linux%20%7C%20Mobile-3b82f6?style=flat)](#はじめる)
[![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL--3.0-10b981?style=flat)](../../LICENSE)

<sub><a href="../../README.md">English</a> · <a href="README.vi.md">Tiếng Việt</a> · <a href="README.de.md">Deutsch</a> · <a href="README.zh.md">中文</a> · <strong>日本語</strong> · <a href="README.ko.md">한국어</a> · <a href="README.es.md">Español</a></sub>

<h3>あなたの仕事があなた自身のものとして残り、AI が確かな成果で信頼に応えるローカルスタジオ。</h3>

<p>
  執筆・開発・リサーチ・クオンツ検証まで、ひとつのデスクトップアプリとモバイルアプリでシームレスに。<br />
  普段使っている AI モデルをそのまま繋ぎ、秩序あるチームへ委任し、大切な判断は常にあなた自身が承認できます。
</p>

<p>
  <a href="#哲学"><strong>思想</strong></a> &nbsp;·&nbsp;
  <a href="#workbenches"><strong>4つの Workbench</strong></a> &nbsp;·&nbsp;
  <a href="#チーム"><strong>Boss と Bots</strong></a> &nbsp;·&nbsp;
  <a href="#機能ツアー"><strong>機能ツアー</strong></a> &nbsp;·&nbsp;
  <a href="#対応エージェント"><strong>対応エージェント</strong></a> &nbsp;·&nbsp;
  <a href="#対応ai"><strong>AI モデル</strong></a> &nbsp;·&nbsp;
  <a href="#はじめる"><strong>はじめる</strong></a>
</p>

<img src="../assets/readme-features/hero-overview.webp" alt="Custos Studio — 静かな作業スペース、Boss と Bots の連携、モバイルからのワンタップ承認" width="940" />

</div>

---

<a id="哲学"></a>

## Custos が生まれた理由

現在の多くの AI ツールは、タブを閉じた瞬間に文脈が消えてしまう一時的なチャット画面か、許可なくコードを書き換えたり下書きを送信したりしながら裏でバッテリーを消費する自律エージェントかという、極端な二択を強いています。

**Custos**（ラテン語で「守護者」）は、もっと穏やかな前提から設計されています。**AI はあなたのパソコンの中で働き、境界を守り、承認を求める前に確かな証拠を示すべきだ**という考え方です。

- **記憶はあなたのドライブに留まります。** メモ、ドキュメント、コード、引用元、作業履歴はすべてローカルに残り、ブラウザタブと一緒に消えることはありません。
- **実行ではなく下書きから。** エージェントはテストを通過した差分や原典ページ付きの調査レポート、送信前の返信案などを準備し、あなたが許可するまで静かに受信箱で待機します。
- **静けさを保つ空間分離。** 作業に集中する場、チームで調整する場、承認を確認する場を分けているため、エージェントのやり取りが本来の作業を覆い隠しません。
- **必要なときだけ目覚める軽やかさ。** 専門ツールは使わない間は静かに休止し、開いた瞬間に立ち上がり、閉じればすぐリソースを解放します。

---

<a id="workbenches"></a>

## 目的別の 4 つの Workbench

Custos はその時の思考に合わせて空間を切り替えます。4 つの Workbench は上部バーに並び、**Copilot** は最初から利用可能、**Coding**・**Research**・**Quant** はローカルにあれば自動認識し、未導入でもワンクリックで取得してすぐ開けます。

<table>
<tr>
<td width="25%" align="center" valign="top">
  <img src="../../apps/desktop/ui/public/assets/owl-copilot.png" alt="Copilot" width="52" /><br />
  <strong>Copilot</strong><br />
  <sub>日常のアシスタント</sub>
  <p align="left"><sub>日々の優先事項を整理し、ローカルの Markdown メモを育て、朝のブリーフィングや送信前の Outbox 下書き確認を静かにこなします。</sub></p>
</td>
<td width="25%" align="center" valign="top">
  <img src="../../apps/desktop/ui/public/assets/owl-coding.png" alt="Coding" width="52" /><br />
  <strong>Coding</strong><br />
  <sub>ソフトウェア開発</sub>
  <p align="left"><sub>メインブランチに触れない隔離ブランチで変更を試し、複数の解法を並列で比較して、実際のテスト結果と並べて差分を確認できます。</sub></p>
</td>
<td width="25%" align="center" valign="top">
  <img src="../../apps/desktop/ui/public/assets/owl-research.png" alt="Research" width="52" /><br />
  <strong>Research</strong><br />
  <sub>根拠に基づく調査</sub>
  <p align="left"><sub>出典の捏造なしに PDF を精読・統合。すべての主張から元の PDF ページと該当箇所へ直接ジャンプでき、ローカル Python ノートとも連携します。</sub></p>
</td>
<td width="25%" align="center" valign="top">
  <img src="../../apps/desktop/ui/public/assets/owl-quant.png" alt="Quant" width="52" /><br />
  <strong>Quant</strong><br />
  <sub>規律ある戦略検証</sub>
  <p align="left"><sub>未来情報の混入（先読み）を防いだ時点厳守のバックテスト、過学習リスクの診断、ワンクリックの緊急一時停止スイッチを備えています。</sub></p>
</td>
</tr>
</table>

---

<a id="チーム"></a>

## ひとりの統括役、無限の専門家たち

いくつものチャット欄を行き来して自分でつなぎ合わせる代わりに、Custos は明確なチーム体制を提供します。

- **Snowy Owl Boss（固定の統括役）** — 常に待機する唯一の窓口。自然な言葉で目標を伝えるだけで、手順を分解し、適切なスペシャリストへ割り振り、成果物ボードを整理して重要な判断をあなたへ届けます。
- **カスタム Specialist Bots（必要に応じて作成）** — 固定メンバーに縛られません。役割、担当 Workbench、使用モデル、操作権限の範囲、16 種類のマスコットを選んで何体でも作成できます。
- **秩序あるグループ協調** — ボット同士が連携するときは発言ターン数に上限を設け、堂々巡りの無駄話をせず確実に結論へ導きます。
- **デスクを離れても状況を把握** — **Custos Mobile** を QR コードで 5 秒ペアリングすれば、PC 上のリポジトリ状態、実行ログ、差分、ターミナルを手元で確認し、ワンタップで承認できます。

<table>
<tr>
<td colspan="6" valign="middle">
  <img src="../../apps/desktop/ui/public/custos-mascots/snowy-owl.webp" alt="Snowy Owl Boss" width="64" align="left" hspace="14" />
  <strong>Snowy Owl Boss</strong> &nbsp;<code>統括責任者</code><br />
  <sub>落ち着いた唯一の窓口 · 大きな目標を明確な計画へと整理し、あなたが作った Specialist Bots を連携させ、共有ボードへ成果をまとめ、最終承認を必ず待ちます。</sub>
</td>
</tr>
<tr>
<td width="16%" align="center" valign="top">
  <img src="../../apps/desktop/ui/public/custos-mascots/red-panda.webp" alt="Red Panda" width="54" /><br />
  <strong>Red Panda</strong><br />
  <sub>Copilot 例</sub><br />
  <sub>要約と送信下書き</sub>
</td>
<td width="16%" align="center" valign="top">
  <img src="../../apps/desktop/ui/public/custos-mascots/barn-owl.webp" alt="Barn Owl" width="54" /><br />
  <strong>Barn Owl</strong><br />
  <sub>Coding 例</sub><br />
  <sub>レビューとテスト</sub>
</td>
<td width="16%" align="center" valign="top">
  <img src="../../apps/desktop/ui/public/custos-mascots/red-fox.webp" alt="Red Fox" width="54" /><br />
  <strong>Red Fox</strong><br />
  <sub>Coding 例</sub><br />
  <sub>バグ調査と切り分け</sub>
</td>
<td width="16%" align="center" valign="top">
  <img src="../../apps/desktop/ui/public/custos-mascots/star-shiba.webp" alt="Star Shiba" width="54" /><br />
  <strong>Star Shiba</strong><br />
  <sub>Research 例</sub><br />
  <sub>文献と出典探索</sub>
</td>
<td width="16%" align="center" valign="top">
  <img src="../../apps/desktop/ui/public/custos-mascots/amethyst-owl.webp" alt="Amethyst Owl" width="54" /><br />
  <strong>Amethyst Owl</strong><br />
  <sub>Research 例</sub><br />
  <sub>複数文献の統合</sub>
</td>
<td width="16%" align="center" valign="top">
  <img src="../../apps/desktop/ui/public/custos-mascots/pine-bear.webp" alt="Pine Bear" width="54" /><br />
  <strong>Pine Bear</strong><br />
  <sub>Quant 例</sub><br />
  <sub>リスクと安全監視</sub>
</td>
</tr>
</table>

<sub><em>上記は 6 つの出発例です。プロジェクトや権限に合わせて、独自の Specialist Bots を自由に増やせます。</em></sub>

---

<a id="機能ツアー"></a>

## 機能ツアー

<table>
<tr>
<td width="50%" valign="top">
  <img src="../assets/readme-features/boss-and-bots.webp" alt="Snowy Owl Boss が専門ボットへタスクを配分" width="100%" /><br /><br />
  <strong>チーム全体への明快な委任</strong><br />
  <sub>Boss に一度目標を伝えるだけで作業が各専門家へ分担され、完成した成果物が共有ボードに並びます。</sub>
</td>
<td width="50%" valign="top">
  <img src="../assets/readme-features/work-room.webp" alt="チャットに邪魔されない落ち着いた編集画面" width="100%" /><br /><br />
  <strong>チャットの雑音がない集中キャンバス</strong><br />
  <sub>読む・書く・修正案を比較する作業を、集中力を妨げない広い画面で落ち着いて進められます。</sub>
</td>
</tr>
<tr>
<td width="50%" valign="top">
  <img src="../assets/readme-features/approvals-proof.webp" alt="わかりやすい許可カードと検証結果" width="100%" /><br /><br />
  <strong>平易な言葉での承認と証拠</strong><br />
  <sub>重要な操作の前には影響するファイルとテスト結果をまとめたカードで一時停止し、確認後に実行します。</sub>
</td>
<td width="50%" valign="top">
  <img src="../assets/readme-features/mobile-companion.webp" alt="Custos Mobile QR 連携とワンタップ承認" width="100%" /><br /><br />
  <strong>Custos Mobile コンパニオン</strong><br />
  <sub>ホスト環境や GitHub ブランチ・PR の状況を手元で確認し、どこからでもワンタップで承認できます。</sub>
</td>
</tr>
<tr>
<td width="50%" valign="top">
  <img src="../assets/readme-features/coding-race.webp" alt="隔離ブランチで複数の解法を比較" width="100%" /><br /><br />
  <strong>複数の解決策を並べて比較</strong><br />
  <sub>Claude・Codex・Gemini をリポジトリの安全なコピー上で同時に走らせ、最も簡潔でテストが通る案を選べます。</sub>
</td>
<td width="50%" valign="top">
  <img src="../assets/readme-features/coding-diff.webp" alt="テスト出力と並んだ差分ビュー" width="100%" /><br /><br />
  <strong>テストで裏付けられたビジュアル差分</strong><br />
  <sub>メインブランチへ取り込む前に、すべての変更行とローカルテストの合格ログを並べて確認できます。</sub>
</td>
</tr>
<tr>
<td width="50%" valign="top">
  <img src="../assets/readme-features/research-citations.webp" alt="要約の引用から PDF の該当ページへジャンプ" width="100%" /><br /><br />
  <strong>元ページへ直結する引用</strong><br />
  <sub>調査メモの任意の記述をクリックすると、元の PDF ファイル内のハイライト箇所へ即座に移動します。</sub>
</td>
<td width="50%" valign="top">
  <img src="../assets/readme-features/quant-backtest.webp" alt="先読みリークのないクオンツ検証" width="100%" /><br /><br />
  <strong>誠実なシミュレーションと即時停止</strong><br />
  <sub>未来データの混入を防いだ検証と過学習リスク診断を行い、いつでもワンクリックで停止できます。</sub>
</td>
</tr>
</table>

---

<a id="対応エージェント"></a>

## 対応エージェント

**あらゆる CLI エージェント**に対応 — **45 種類の内蔵ハーネス**に加え、`custos start <agent>` でガバナンス付き MCP &amp; KV キャッシュ連携を利用できます。

<p>
  <a href="https://docs.anthropic.com/en/docs/claude-code"><kbd><img src="../../apps/desktop/ui/public/assets/provider-logo/anthropic.jpg" alt="Claude Code" width="16" valign="middle" /> Claude Code</kbd></a> &nbsp;
  <a href="https://github.com/openai/codex"><kbd><img src="../../apps/desktop/ui/public/assets/provider-logo/openai.jpg" alt="Codex" width="16" valign="middle" /> Codex</kbd></a> &nbsp;
  <a href="https://github.com/google-gemini/gemini-cli"><kbd><img src="../../apps/desktop/ui/public/assets/provider-logo/gemini.jpg" alt="Gemini CLI" width="16" valign="middle" /> Gemini CLI</kbd></a> &nbsp;
  <a href="https://docs.github.com/en/copilot/how-tos/set-up/install-copilot-cli"><kbd><img src="../../apps/desktop/ui/public/assets/provider-logo/github-copilot.jpg" alt="GitHub Copilot" width="16" valign="middle" /> GitHub Copilot</kbd></a> &nbsp;
  <a href="https://deepseek-harness.github.io/deepseek-harness/"><kbd><img src="../../apps/desktop/ui/public/assets/provider-logo/deepseek.jpg" alt="DeepSeek Harness" width="16" valign="middle" /> DeepSeek Harness</kbd></a> &nbsp;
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
  <a href="../../platform/integrations/data/harnesses.json"><kbd>+ 45 ハーネス &amp; 任意の CLI</kbd></a>
</p>

---

<a id="対応ai"></a>

## あらゆる AI モデルを接続（自動検出）

接続されたアカウントやエンドポイントから**利用可能なモデルを自動検出**—**マルチアカウント OAuth プーリング**、クォータ自動切替、オフライン時の **VRAM 適合ローカル GGUF** に対応します。

<p>
  <a href="https://docs.anthropic.com/"><kbd><img src="../../apps/desktop/ui/public/assets/provider-logo/anthropic.jpg" alt="Anthropic" width="16" valign="middle" /> Anthropic (OAuth &amp; API)</kbd></a> &nbsp;
  <a href="https://platform.openai.com/"><kbd><img src="../../apps/desktop/ui/public/assets/provider-logo/openai.jpg" alt="OpenAI" width="16" valign="middle" /> OpenAI / Codex (OAuth &amp; API)</kbd></a> &nbsp;
  <a href="https://ai.google.dev/"><kbd><img src="../../apps/desktop/ui/public/assets/provider-logo/gemini.jpg" alt="Google Gemini" width="16" valign="middle" /> Google · Gemini · Vertex (OAuth &amp; API)</kbd></a> &nbsp;
  <a href="https://github.com/features/copilot"><kbd><img src="../../apps/desktop/ui/public/assets/provider-logo/github-copilot.jpg" alt="GitHub Copilot" width="16" valign="middle" /> GitHub Copilot</kbd></a> &nbsp;
  <a href="https://www.deepseek.com/"><kbd><img src="../../apps/desktop/ui/public/assets/provider-logo/deepseek.jpg" alt="DeepSeek" width="16" valign="middle" /> DeepSeek</kbd></a> &nbsp;
  <a href="https://openrouter.ai/"><kbd>OpenRouter</kbd></a> &nbsp;
  <a href="https://groq.com/"><kbd>Groq · Cerebras · Together · Mistral</kbd></a> &nbsp;
  <a href="https://github.com/ggml-org/llama.cpp"><kbd>llama.cpp / GGUF (オフライン)</kbd></a> &nbsp;
  <a href="https://ollama.com/"><kbd>Ollama (オフライン)</kbd></a> &nbsp;
  <kbd>+ 20 以上のゲートウェイ &amp; OpenAI 互換 API</kbd>
</p>

---

<a id="はじめる"></a>

## はじめる

ソースコードからローカルで起動できます（**Rust** と **Node.js 20+** が必要です）：

```bash
# 1. ローカルの Custos エンジンを起動
cargo run -p custos-daemon

# 2. Desktop Studio を起動
npm --prefix apps/desktop/ui install
npm --prefix apps/desktop/ui run dev

# 3. （任意）Mobile Companion を起動
npm --prefix apps/mobile/ui install
npm --prefix apps/mobile/ui run dev
```

---

## ドキュメント

ガイド・安全性設計・技術リファレンスは **[docs/](../README.md)** をご覧ください：

- **[製品と画面構成の概要](../architecture/ecosystem-overview-and-surfaces.md)**
- **[アーキテクチャと承認モデル](../architecture/README.md)**
- **[効率と休止メカニズム](../architecture/runtime-efficiency-and-hibernation.md)**
- **[CLI・SDK・MCP ガイド](../development/cli-sdk-and-mcp-guide.md)**
- **[技術仕様書（SSOT）](../../Custos.md)**

<details>
<summary><strong>コントリビューター向け：リポジトリ構成とチェックコマンド</strong></summary>

<br />

```text
Custos/
├── platform/        # コア層: contracts, storage, integrations, engine
├── workbenches/     # 専門モジュール: assistant (Copilot), coding, research, quant
├── sdk/             # JSON-RPC プロトコル & Rust クライアント
├── apps/
│   ├── daemon/      # ローカルランタイムサーバー
│   ├── desktop/     # Tauri v2 ホスト & React UI
│   ├── mobile/      # モバイルコンパニオン UI
│   ├── website/     # 製品紹介・ドキュメントサイト
│   ├── cli/         # CLI ツール
│   └── cloud/       # 任意の同期サービス
├── tests/           # 契約・E2E・UI スモークテスト
├── xtask/           # レイヤー境界・品質チェック
└── docs/            # ガイド・設計仕様・各国語 README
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

## ライセンス

Custos は **[GNU AGPL-3.0 ライセンス](../../LICENSE)** のもとで公開されているフリー・オープンソースソフトウェアです。
