import type { RawProductDocGuide } from './productDocsViPart1';

export const PRODUCT_DOCS_EN_PART1: RawProductDocGuide[] = [
  {
    slug: 'what-is-custos',
    chapterId: 'getting-started',
    chapterTitle: '01. Getting Started',
    title: 'What Is Custos?',
    summary:
      'A calm, local-first AI workspace on your computer — where your files stay yours, AI always asks before important actions, and results are verified before finishing.',
    mascot: '/mascots/custos-owl.png',
    accent: 'sky',
    readMinutes: 4,
    markdown: `Custos is a desktop workspace built to help you get real work done alongside AI — calmly, privately, and with dependable results. Instead of cramming every task into a single endless chat thread where decisions get buried, Custos organizes your work into focused rooms and checks every deliverable before calling it finished.

## Who Custos Is Built For

Whether you want a thoughtful daily organizer or a specialized environment for technical and analytical work, Custos adapts to how you spend your day:

- **Builders, writers & operators**: Draft notes, organize daily plans, and review outgoing emails safely in an Outbox before anything is sent with [Copilot](#/docs/copilot-guide).
- **Software engineers**: Delegate code changes onto isolated branches, compare side-by-side solutions, and merge only after your test suite passes with [Coding](#/docs/coding-guide).
- **Researchers & analysts**: Build reading collections, verify every claim against its original source citation, and run live Python notebooks with [Research](#/docs/research-guide).
- **Quantitative traders & researchers**: Design strategies, run clean historical backtests free from future-data leakage, and review risk metrics before approving next steps with [Quant](#/docs/quant-guide).

## Three Simple Promises

Everything in Custos is guided by three everyday commitments so you never have to second-guess what your AI tools are doing:

| Promise | What It Means for Your Everyday Work |
| --- | --- |
| **Your work lives on your computer** | Your documents, source code, notes, and workspace history stay right on your hard drive. Custos never silently mirrors your folders to a third-party cloud. |
| **AI asks before important actions** | AI can read context and prepare drafts freely, but before sending an email, deleting files, merging code, or placing an order, Custos shows a clear approval card and waits for you. |
| **Results are checked before finishing** | Custos goes beyond plausible-sounding answers: code patches run against your tests, research reports verify source quotes, and strategies run through risk checks. |

## Only Turn On the Topics You Actually Use

You never have to wade through menus built for someone else's job. On first launch, you simply pick the work topics relevant to you. If you only use **Copilot** and **Research**, all coding and quantitative tools stay completely out of sight so your workspace remains clean and uncluttered.

> [!TIP]
> You can turn topics on or off anytime in Settings without losing a single saved note, project, or conversation — learn more in [Workbenches & Add-ons](#/docs/workbenches-and-addons).

## Where to Go Next

1. Install the app and connect your preferred AI model in [Install & First Run](#/docs/install-and-first-run).
2. Tour the screen layout in [Three Calm Rooms](#/docs/three-calm-rooms).
3. Meet your AI coordinator in [Boss & Specialist Bots](#/docs/boss-and-specialist-bots).`,
  },
  {
    slug: 'install-and-first-run',
    chapterId: 'getting-started',
    chapterTitle: '01. Getting Started',
    title: 'Install & First Run',
    summary:
      'Set up Custos on macOS, Windows, or Linux, choose your initial work topics on first launch, and connect Claude, OpenAI, Gemini, or an offline model on your own machine.',
    mascot: '/mascots/snowy-owl.webp',
    accent: 'sky',
    readMinutes: 5,
    markdown: `Getting up and running with Custos takes about three minutes. There are no network ports to forward, no complex background servers to configure, and no mandatory Custos cloud subscription required.

## Installing Custos on Your Computer

Download the native installer for your operating system and open it like any standard desktop app:

| Operating System | Recommended Install Method | Minimum Requirements |
| --- | --- | --- |
| **macOS** | Open the \`.dmg\` file and drag Custos into **Applications**. | macOS 13 or later (Apple Silicon or Intel), 8 GB RAM |
| **Windows** | Run the signed \`.msi\` installer and follow the setup prompts. | Windows 10/11 (64-bit), 8 GB RAM |
| **Linux** | Launch the \`.AppImage\` directly or install the \`.deb\` package. | Ubuntu 22.04+, Fedora 39+, or equivalent |

If you prefer launching or checking status from your terminal after installing, a single command brings your workspace up:

\`\`\`bash
custos up
\`\`\`

## Choosing Your Topics on First Launch

The first time you open Custos, a short welcome screen walks you through three quick choices:

1. **Pick a home folder on your machine**: Choose where your local projects, notes, and workspace history should live (for example, \`~/Work\` or \`Documents/Custos\`).
2. **Select the work topics you want active**: Toggle one or more of [Copilot](#/docs/copilot-guide), [Coding](#/docs/coding-guide), [Research](#/docs/research-guide), and [Quant](#/docs/quant-guide).
3. **Choose your language & visual comfort**: Pick English or Vietnamese alongside the calm dark workspace theme.

> [!NOTE]
> Custos only creates specialist assistants for the topics you enable, keeping your sidebar tidy and memory usage remarkably light from day one.

## Connecting Your Favorite AI Account or Offline Model

Custos lets you bring the AI accounts you already trust — or work completely offline on your own hardware — with zero vendor lock-in:

- **Cloud AI accounts**: Connect **Claude**, **OpenAI**, or **Google Gemini** in seconds. You can pair a deep-reasoning model for complex planning with a fast, lightweight model for quick summaries.
- **Existing CLI sign-ins**: If you are already signed in to tools like Claude Code or Codex on your computer, Custos detects them automatically so you can start right away without pasting keys twice.
- **Offline models on your machine (Ollama / LM Studio)**: Run open-weight models locally on your laptop when flying, working off the grid, or reviewing confidential documents that must never leave your device.

> [!TIP]
> You can switch models at any time from the model selector in the bottom bar — even mid-project. Next, take a quick tour of the interface in [Three Calm Rooms](#/docs/three-calm-rooms).`,
  },
  {
    slug: 'three-calm-rooms',
    chapterId: 'getting-started',
    chapterTitle: '01. Getting Started',
    title: 'Three Calm Rooms',
    summary:
      'Understand how Custos separates focused solo creation (Work), multi-step delegation (Team), and clear timeline oversight (Supervision) so your screen never feels cluttered.',
    mascot: '/mascots/cloud-bunny.webp',
    accent: 'peach',
    readMinutes: 4,
    markdown: `Most AI apps squeeze chat messages, file trees, background logs, and pop-up alerts onto a single busy screen until it feels overwhelming. Custos keeps your mind clear by organizing everything into three calm rooms — each designed for one distinct mode of work.

## How the Three Spaces Fit Together

You can move effortlessly between the three rooms from the top bar at any time:

| Room | Your Mindset | What Lives Here |
| --- | --- | --- |
| **Work** | Deep, hands-on focus with AI right beside you | Your clean editor, side-by-side code diff, or analysis notebook tailored to your active work topic. |
| **Team** | Delegating larger goals & collaborating | Direct conversations with \`Boss\`, specialist \`Bots\`, shared group rooms, and pinned deliverables. |
| **Supervision** | Reviewing progress, approvals & history | A single chronological timeline of active runs, pending approval cards, and verified completion summaries. |

## Work: Focused Creation Without Background Noise

When you step into **Work**, background activity stays quiet so you can think clearly. The canvas adapts naturally to whichever topic you are working in:

- In [Copilot](#/docs/copilot-guide), you see your notes, daily agenda, and safe Outbox drafts.
- In [Coding](#/docs/coding-guide), you see your project files, visual diffs, and an integrated terminal.
- In [Research](#/docs/research-guide) and [Quant](#/docs/quant-guide), you see your reading library, interactive Python notebooks, and performance summaries.

## Team: Delegating Like You Work With Colleagues

Whenever a task spans several steps — like gathering background notes, drafting a plan, and cross-checking numbers — step into **Team**. Describe the outcome you want to \`Boss\`, or bring two specialist \`Bots\` into a shared discussion room. Learn how coordination works in [Boss & Specialist Bots](#/docs/boss-and-specialist-bots).

## Supervision: Complete Clarity in One Timeline

You never have to wonder what an assistant changed behind the scenes. **Supervision** gathers every background task and decision point into one calm view:

- **Pending Approvals**: Inspect clear, plain-language approval cards and confirm or decline in one click (or from your pocket via [Custos Mobile](#/docs/mobile-on-the-go)).
- **History & Verified Results**: Revisit any completed job to see which sources were consulted, what changed, and which checks passed before completion.

> [!TIP]
> Jump between **Work**, **Team**, and **Supervision** instantly from the keyboard using \`Cmd+1\`, \`Cmd+2\`, and \`Cmd+3\` on macOS (or \`Ctrl+1\`, \`Ctrl+2\`, and \`Ctrl+3\` on Windows and Linux).`,
  },
  {
    slug: 'copilot-guide',
    chapterId: 'workbenches',
    chapterTitle: '02. Work Topics (Workbenches)',
    title: 'Copilot — Your Daily Personal Assistant',
    summary:
      'Capture notes, shape daily plans, review outgoing emails and messages safely in your Outbox before anything is sent, and automate recurring routines.',
    mascot: '/mascots/owl-copilot.png',
    accent: 'sky',
    readMinutes: 5,
    markdown: `**Copilot** is your calm everyday home inside Custos — purpose-built for writing, planning, summarizing meetings, organizing files, and preparing communications without ever worrying that AI might send an unreviewed message on your behalf.

## How the Copilot Screen Is Organized

When you open Copilot inside the [Work](#/docs/three-calm-rooms) room, everything is laid out across three clean panels:

- **Notes & Today's Plan (Left)**: Quick access to daily agendas, project checklists, and reference documents you are using this week.
- **Writing & Planning Canvas (Center)**: A distraction-free Markdown editor where you and your assistant co-write briefs, polish memos, or turn rough meeting notes into clear action items.
- **Safe Outbox (Right)**: A dedicated staging tray where every drafted email, reply, or calendar invite waits calmly for your final review.

## Safe Outbox Drafts: Prepared for You, Never Sent Silently

Handing communication tasks to AI should save you time without risking awkward mistakes. Copilot enforces a strict **Outbox** workflow for every external message:

| Step | What Copilot Prepares | What Stays Under Your Control |
| --- | --- | --- |
| **1. Draft Preparation** | Pulls relevant context from your notes to draft recipients, subject lines, and message text. | Nothing leaves your computer while drafts are being prepared or revised. |
| **2. Outbox Review** | Highlights key dates, attachments, and tone choices in a clean preview card. | Edit any sentence directly or ask Copilot to make it shorter, warmer, or more formal. |
| **3. Final Send Approval** | Delivers the message or saves it to your mail app only after you click **Approve & Send**. | You always press the final button — see [Approvals & Privacy](#/docs/approvals-and-privacy). |

## Recurring Routines That Save Time Every Week

Instead of typing the same instructions every morning, you can schedule gentle **Routines** so helpful preparation happens automatically:

1. **Morning Briefing (8:00 AM)**: Summarizes unfinished items from yesterday, highlights upcoming meetings, and suggests three realistic priorities for today.
2. **Friday Weekly Wrap-Up**: Gathers completed tasks and key project notes from the week into a concise status update ready for your review.
3. **Downloads & Receipt Tidy-Up**: Proposes clean folder destinations for scattered PDFs, invoices, and screenshots — always showing a preview list before moving a single file.

> [!TIP]
> Away from your desk? Your morning briefings and pending Outbox drafts appear right at the top of the \`Feed\` tab in [Custos Mobile](#/docs/mobile-on-the-go) so you can review and approve them in seconds.`,
  },
  {
    slug: 'coding-guide',
    chapterId: 'workbenches',
    chapterTitle: '02. Work Topics (Workbenches)',
    title: 'Coding — Isolated Branches & Verified Merges',
    summary:
      'Build software rapidly while keeping your main project folder untouched: work on isolated branches, inspect visual diffs, race two candidate solutions, and merge only when tests pass.',
    mascot: '/mascots/owl-coding.png',
    accent: 'mint',
    readMinutes: 6,
    markdown: `**Coding** is crafted for developers who love how fast AI can explore and write code, yet refuse to let half-finished edits break their active working folder or slip untested changes onto their main branch.

## Isolated Branches Keep Your Main Folder Untouched

In ordinary AI coding tools, when an assistant edits half a dozen files in place, you cannot run your own local build or switch branches until it finishes. Custos prevents collisions completely:

- Every coding task runs inside its own **isolated branch workspace** on your machine.
- Your primary project folder stays clean and undisturbed while AI writes code, installs test fixtures, or experiments with refactors.
- You can run three separate bug fixes or feature tasks in parallel without any assistant ever overwriting another's files.

## Let Two Candidate Solutions Race Side by Side

When tackling a tricky bug or architectural refactor, you do not have to guess which AI model will produce cleaner code. Start a **Candidate Race** and compare real outcomes instead of promises:

| What Gets Compared | Candidate A (e.g., Claude) | Candidate B (e.g., Codex / Gemini) |
| --- | --- | --- |
| **Working Directory** | Isolated branch workspace A | Isolated branch workspace B |
| **Automated Verification** | Runs your project's real build and test suite | Runs the exact same build and test suite |
| **How You Pick a Winner** | Shows passing tests, lines changed, and a clean diff | Keep the cleaner verified patch in one click and discard the other |

## Visual Diffs, Built-In Terminal & Test-Gated Merges

Everything you need to inspect and land changes lives right inside the **Coding** canvas:

1. **Side-by-Side Visual Diff**: Review every added or removed line with concise plain-English notes explaining *why* each file changed.
2. **Built-In Terminal**: Open a live terminal directly inside any isolated branch to test the app yourself, inspect logs, or run familiar Git commands.
3. **Verified Merge Gate**: The **Merge to Main** action lights up only after your required build and test checks succeed.

> [!IMPORTANT]
> Before running high-impact actions — such as deleting directories, installing unfamiliar system tools, or pushing commits to a remote repository — Custos pauses and presents a clear approval card. See [Approvals & Privacy](#/docs/approvals-and-privacy) for details.

> [!TIP]
> Combine Coding with [Boss & Specialist Bots](#/docs/boss-and-specialist-bots) to pair an implementation Bot with an independent testing Bot that checks edge cases before asking for your review.`,
  },
  {
    slug: 'research-guide',
    chapterId: 'workbenches',
    chapterTitle: '02. Work Topics (Workbenches)',
    title: 'Research — Citation-Verified Synthesis & Notebooks',
    summary:
      'Organize reading collections, check every written claim against real source passages to prevent fabricated citations, run live Python notebooks, and turn findings into clear reports.',
    mascot: '/mascots/owl-research.png',
    accent: 'lavender',
    readMinutes: 5,
    markdown: `In serious research, the biggest flaw of generic AI chat is fluent synthesis backed by misquoted numbers or invented references. **Research** in Custos ensures every takeaway stays anchored to real documents and reproducible analysis on your machine.

## Organizing Your Reading Collections

Build durable, searchable libraries on your computer for every topic or project you study:

- **Bring all your primary materials together**: Drop PDFs, academic papers, financial filings, CSV datasets, and your own Markdown notes into a named **Collection**.
- **Search by concept, not just exact words**: Ask questions across hundreds of pages and jump straight to the relevant paragraphs even when authors use different terminology.
- **Connect scholarly catalogs**: Pull open-access papers and publication metadata directly into your library when literature connectors are enabled in [Workbenches & Add-ons](#/docs/workbenches-and-addons).

## Checking Every Claim Against Real Citations

Whenever Custos drafts a literature review, market brief, or Q&A summary from your collection, every factual statement goes through an automatic source check:

| Citation Badge | What It Means | Your Next Move |
| --- | --- | --- |
| **Source Verified** | The statement directly matches the cited passage or table in your original document. | Click the citation badge to open the exact PDF page with the supporting quote highlighted. |
| **Check Nuance** | The source discusses the topic, but scope, dates, or conditions differ slightly. | Compare the source passage side by side and tighten the wording in one click. |
| **Needs Evidence** | No source in your current collection backs this claim yet. | Remove the unsupported sentence or add a primary source before finalizing. |

> [!IMPORTANT]
> Custos never invents paper titles, author lists, or publication years. Every citation badge points to an actual document stored in your collection or verified catalog.

## Interactive Python Notebooks That Never Leave Stale Numbers

Great reports often blend reading with quantitative analysis. **Research** embeds an interactive Python notebook right beside your report draft:

1. Ask your assistant to load a dataset, clean columns, run statistical summaries, and plot charts inside the notebook.
2. Pin key charts and summary tables directly into your written report.
3. **Automatic freshness tracking**: If you update an input spreadsheet or edit an earlier formula cell, Custos immediately flags downstream charts and tables to re-run — ensuring your finished report never contains outdated numbers.

> [!TIP]
> Need extra horsepower for a large dataset or model run? You can borrow a cloud GPU from Colab or Kaggle without moving your project away from Custos — see [Workbenches & Add-ons](#/docs/workbenches-and-addons).`,
  },
  {
    slug: 'quant-guide',
    chapterId: 'workbenches',
    chapterTitle: '02. Work Topics (Workbenches)',
    title: 'Quant — Clean Backtests & Safe Risk Controls',
    summary:
      'Design systematic strategies, run historical backtests that guard against future-data leakage, read clear risk and drawdown summaries, and approve paper or live steps safely.',
    mascot: '/mascots/owl-quant.png',
    accent: 'amber',
    readMinutes: 6,
    markdown: `**Quant** provides a disciplined, transparent workspace for designing systematic trading and portfolio strategies. Rather than chasing flattering backtest curves that fall apart in real markets, Custos helps you catch hidden data flaws early and keeps every risk threshold firmly in your hands.

## Designing Strategies With Realistic Assumptions

Start from a plain-language market hypothesis or open an existing Python strategy file directly in the [Work](#/docs/three-calm-rooms) room:

- **Clear signal & sizing rules**: Define entry and exit logic alongside realistic trading fees, slippage assumptions, and position-sizing caps.
- **Offline backtest execution**: Historical test runs execute in a network-isolated environment so strategies evaluate strictly against your pinned historical dataset with zero unexpected external lookups.

## Clean Historical Backtests That Prevent Future-Data Leakage

Two subtle traps ruin most AI-assisted backtests: accidentally peeking at tomorrow's prices when computing today's signal, and tuning parameters until they memorize historical noise. **Quant** automatically screens for both before presenting results:

| Safeguard Check | What It Catches Early | How Results Appear |
| --- | --- | --- |
| **Future-Leakage Check** | Detects formulas or joins that accidentally reference data unavailable at decision time. | Highlights the offending rule immediately so you can fix it before trusting returns. |
| **Rolling Walk-Forward Test** | Evaluates your strategy across sequential market windows rather than one cherry-picked period. | Displays in-sample versus out-of-sample performance side by side. |
| **Overfitting Risk Check** | Warns when too many parameter variations were tested relative to available market history. | Shows a plain-English confidence rating (Strong / Moderate / High Overfit Risk). |

## Clear Risk & Performance Summaries

Every completed run produces an easy-to-read report card featuring your equity curve, maximum drawdown, risk-adjusted return ratios, turnover and fee drag, worst historical periods, and a sample trade ledger you can audit trade by trade.

## Step-by-Step Approval for Paper and Live Stages

In Custos, an AI model can never promote a strategy or place external orders on its own:

1. **Historical Research**: Experiment freely on local market datasets with zero external exposure.
2. **Paper Simulation**: Moving a verified strategy into live-data paper tracking requires your explicit confirmation on an approval card.
3. **Live Limits & 1-Tap Pause**: Any real-account step or risk-limit change requires your direct approval. At all times, a prominent **Emergency Pause** control sits ready on both desktop and the \`Ops\` tab of [Custos Mobile](#/docs/mobile-on-the-go) so you can halt strategy execution instantly in one tap.

> [!NOTE]
> Your proprietary strategy code and local market datasets remain stored privately on your computer — review full data guarantees in [Approvals & Privacy](#/docs/approvals-and-privacy).`,
  },
];
