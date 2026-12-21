import type { RawProductDocGuide } from './productDocsViPart1';

export const PRODUCT_DOCS_EN_PART2: RawProductDocGuide[] = [
  {
    slug: 'boss-and-specialist-bots',
    chapterId: 'team-and-safety',
    chapterTitle: '03. Your AI Team & Safety',
    title: 'Boss & Specialist Bots',
    summary:
      'Meet your Snowy Owl coordinator Boss and see how multi-step goals are smoothly planned and handed off to specialist Bots tailored to the topics you have enabled.',
    mascot: '/mascots/barn-owl.webp',
    accent: 'amber',
    readMinutes: 5,
    markdown: `When a project takes more than one quick prompt — like pulling insights from three documents, updating a codebase, and summarizing what changed — copying snippets back and forth across separate chat tabs quickly becomes exhausting. Inside the [Team](#/docs/three-calm-rooms) room, Custos gives you a calm, well-organized team led by **Boss**.

## How Boss Coordinates Multi-Step Goals

**Boss** (your Snowy Owl coordinator) acts like a thoughtful project lead sitting right inside your workspace:

- **Understands high-level outcomes**: Tell Boss what you want to achieve in plain language instead of micromanaging individual technical prompts.
- **Shares a clear step-by-step plan**: Before kicking off larger tasks, Boss outlines the proposed sequence of steps so you can adjust direction early.
- **Delegates to the right specialist**: Boss hands each piece of work to the matching specialist \`Bot\`, tracks progress, and brings back a clean summary when every check passes.

## Specialist Bots Created Only for Your Active Topics

Custos never crowds your sidebar with dozens of idle characters you did not ask for. Specialist \`Bots\` appear strictly for the work topics you have turned on:

| Enabled Topic | Typical Specialist Bots | Focused Role & Memory |
| --- | --- | --- |
| **Copilot** | Planner Bot, Writing & Comms Bot | Remembers your preferred writing tone, note templates, and weekly priorities. |
| **Coding** | Builder Bot, Test & Review Bot | Knows your repository layout, coding conventions, and how to run your test suite. |
| **Research** | Literature Bot, Data Notebook Bot | Tracks your primary document collections, citation standards, and analysis scripts. |
| **Quant** | Signal Researcher Bot, Risk Auditor Bot | Keeps track of fee assumptions, drawdown limits, and walk-forward test standards. |

## Focused Memory Without Cross-Topic Confusion

Each specialist Bot maintains its own scoped memory and instructions. That means technical code formatting rules from a software project never bleed into the warm, concise tone you prefer for client emails in [Copilot](#/docs/copilot-guide).

## Choosing Between Boss, 1-on-1 Chat, and Group Rooms

1. **Talk to Boss** whenever a goal spans several steps or bridges two topics (for example, summarizing findings from [Research](#/docs/research-guide) into a weekly plan in Copilot).
2. **Message a specialist Bot directly** for quick, focused tasks where you already know who should handle it — like asking your Test Bot to add edge-case coverage for a new function.
3. **Open a Group Room** when you want two or more Bots collaborating visibly around shared deliverables — covered next in [Group Rooms & Shared Board](#/docs/group-rooms-and-shared-board).

> [!TIP]
> Open any Bot's profile card in the **Team** sidebar to customize its working style, pinned instructions, or preferred AI model at any time.`,
  },
  {
    slug: 'group-rooms-and-shared-board',
    chapterId: 'team-and-safety',
    chapterTitle: '03. Your AI Team & Safety',
    title: 'Group Rooms & Shared Board',
    summary:
      'Collaborate with multiple Bots in a shared room using @mentions, rely on bounded back-and-forth so bots never loop endlessly, and keep deliverables organized on the room board.',
    mascot: '/mascots/red-panda.webp',
    accent: 'peach',
    readMinutes: 5,
    markdown: `Some of the best work happens when two perspectives check each other — like having a feature builder compare notes with a security reviewer, or pairing a literature analyst with a data notebook specialist. **Group Rooms** make multi-bot teamwork feel calm, structured, and purposeful.

## Directing the Conversation With \`@mention\`

Inside a Group Room, Bots never talk over one another randomly. Conversations stay just as orderly as a well-run team channel:

- Type \`@\` followed by a Bot's name (such as \`@Coding\` or \`@Research\`) to ask a specific specialist to weigh in.
- Mention \`@Boss\` whenever you want your coordinator to synthesize perspectives and propose the next concrete step.
- Attach project files, isolated branches, or collection documents directly into the room so every participant works from the exact same context.

## Bounded Back-and-Forth — Bots Never Loop Endlessly

A common frustration in multi-agent tools is watching two AI assistants bounce polite replies back and forth forever, burning through your API usage without making real progress. Custos prevents runaway chatter by design:

| Room Safeguard | Why It Keeps Teamwork Calm & Affordable |
| --- | --- |
| **Bounded turn limits** | Bots can exchange only a short, fixed number of collaborative turns to solve the task before automatically pausing for your input. |
| **Consensus early-stop** | As soon as specialists align on a verified answer, \`Boss\` wraps up the summary immediately instead of adding filler replies. |
| **Instant human override** | Jump in to steer the conversation or pause the room with a single click at any moment. |

## Pinning Deliverables on the Shared Room Board

Important outcomes should never disappear up a scrolling chat history. Every Group Room features a **Shared Board** docked right beside the conversation:

1. **Structured deliverable cards**: Finished drafts, action checklists, verified citation tables, and code diff summaries are pinned cleanly onto the board.
2. **Always up to date**: When a Bot refines a report based on your feedback, the pinned card updates cleanly with version history rather than pasting another wall of text into chat.
3. **One-click handoff to Work**: Click any pinned deliverable on the board to open it directly inside the [Work](#/docs/three-calm-rooms) room for final hands-on polishing.

> [!NOTE]
> Group Rooms and every pinned card on the Shared Board stay synced with the \`Chats\` and \`Team\` tabs on [Custos Mobile](#/docs/mobile-on-the-go) so you can check in from anywhere.`,
  },
  {
    slug: 'approvals-and-privacy',
    chapterId: 'team-and-safety',
    chapterTitle: '03. Your AI Team & Safety',
    title: 'Approvals & Privacy',
    summary:
      'Stay effortlessly in charge with plain-language approval cards, standing permissions for routine steps you trust, instant revocation, and 100% local storage on your machine.',
    mascot: '/mascots/pine-bear.webp',
    accent: 'mint',
    readMinutes: 5,
    markdown: `AI assistance feels genuinely relaxing only when you know nothing surprising can happen behind your back. Custos is built around a simple boundary: AI prepares and verifies the legwork, while you stay firmly in control of every meaningful action and every piece of your data.

## Plain-Language Approval Cards for Important Actions

Custos separates harmless preparation from actions that modify important state or reach outside your computer:

| Action Tier | Default Behavior | Everyday Examples |
| --- | --- | --- |
| **Read & Draft Preparation** | Runs smoothly without interrupting you | Reading project files, searching notes, staging an Outbox draft, or running tests inside an isolated branch. |
| **Meaningful Local Changes** | Shows a clear approval card with a preview | Merging changes into your main branch, deleting or moving batches of files, or installing new developer packages. |
| **External & High-Impact Steps** | Always waits for your explicit confirmation | Sending an actual email, pushing code to GitHub, connecting an external account, or advancing a [Quant](#/docs/quant-guide) stage. |

Every **Approval Card** explains in plain English *who is asking*, *what will happen*, and *which files or accounts are touched*, complete with a quick preview so you can **Approve** or **Decline** confidently in seconds.

## Standing Permissions You Can Revoke Anytime

You should never suffer from pop-up fatigue on routine steps you already trust (like running your project's unit tests inside [Coding](#/docs/coding-guide)):

1. On any approval card, choose **Approve Once** or **Allow for This Session / Project Folder** for routine actions you trust.
2. Every active standing permission is listed transparently inside the [Supervision](#/docs/three-calm-rooms) room — never hidden in obscure config files.
3. Click **Revoke** beside any permission to turn it off immediately.

## Your Files and Workspace History Stay on Your Machine

Privacy in Custos is the default architecture, not an enterprise add-on:

- **Stored locally on your drive**: Your workspace database, notes, reading collections, conversation logs, and source code live directly inside your chosen local folder.
- **Credentials locked in your OS keychain**: API keys and service tokens are stored inside macOS Keychain, Windows Credential Locker, or Linux Secret Service — never written in plain text inside project folders.
- **Minimal, transparent model requests**: When you use a cloud AI provider, only the prompt context needed for your active request goes straight to the provider you chose — and zero bytes leave your machine when using an offline local model.

> [!IMPORTANT]
> Even when you check progress or approve tasks from your phone, traffic between your desktop and phone is encrypted end to end. See how mobile pairing protects your privacy in [Pair Your Phone](#/docs/pair-your-phone).`,
  },
  {
    slug: 'pair-your-phone',
    chapterId: 'mobile-companion',
    chapterTitle: '04. Custos Mobile Companion',
    title: 'Pair Your Phone',
    summary:
      'Link your phone to your computer in seconds by scanning a QR code over home Wi-Fi or stay connected securely while away with zero personal data stored on intermediate relays.',
    mascot: '/mascots/star-shiba.webp',
    accent: 'amber',
    readMinutes: 4,
    markdown: `**Custos Mobile** acts as a calm, pocket-sized remote connected directly to the Custos workspace running on your computer. Step away from your desk for lunch or a commute while keeping full visibility over long-running tasks and pending approvals.

## Pairing in Seconds With a One-Time QR Code

There is no central cloud account to register and no router port-forwarding to wrestle with. Pairing takes three quick steps:

1. On your computer, click **Pair Mobile** in the top bar of Custos to display a single-use pairing QR code.
2. Open **Custos Mobile** on iOS or Android and scan the QR code with your camera.
3. Confirm your phone's label (for example, *Alex's iPhone*) on your desktop screen to lock in the private device link.

Prefer triggering the pairing card from your terminal? Run:

\`\`\`bash
custos pair mobile --qr
\`\`\`

## Seamless Wi-Fi and Away-From-Home Connectivity

Once paired, your phone and desktop maintain a private encrypted connection that adapts automatically as you move around:

| Where You Are | How Your Phone Connects | Privacy Guarantee |
| --- | --- | --- |
| **Same Home or Office Wi-Fi** | Connects directly across your local network for near-instant responsiveness without leaving your building. | Encrypted end to end directly between your phone and computer. |
| **Away From Your Desk (Cellular / Cafe Wi-Fi)** | Automatically switches to an encrypted relay tunnel with zero home-network configuration required. | Relays forward only sealed ciphertext — intermediate servers store zero personal data and can never read your files or messages. |

> [!NOTE]
> Mobile push notifications stay private too: wake-up alerts simply tell your phone a new item is waiting, and the actual preview text is decrypted locally on your device.

## One-Click Device Removal Anytime

You remain in complete control of which mobile devices can reach your computer:

- Open **Settings > Paired Devices** on your desktop to see every linked phone or tablet along with its last active timestamp.
- Upgraded your phone or misplaced a device? Click **Unpair** next to that device on your desktop to revoke its access key immediately.

> [!TIP]
> Ready to use your newly paired phone? Continue to [Using Mobile On the Go](#/docs/mobile-on-the-go) for a tour of the five mobile tabs.`,
  },
  {
    slug: 'mobile-on-the-go',
    chapterId: 'mobile-companion',
    chapterTitle: '04. Custos Mobile Companion',
    title: 'Using Mobile On the Go',
    summary:
      'Navigate the 5 clean mobile tabs (Feed, Team, Chats, Work, Ops), approve pending items in one tap, browse files and Git diffs, and open a live remote terminal from anywhere.',
    mascot: '/mascots/arctic-fox.webp',
    accent: 'sky',
    readMinutes: 5,
    markdown: `**Custos Mobile** is thoughtfully designed for thumb-friendly clarity when you are away from your desk — surfacing essential decisions, clean progress summaries, and quick inspection tools without squeezing a tiny desktop window onto a phone screen.

## Five Clean Tabs for Everything Away From Your Desk

The bottom navigation bar organizes your remote workspace into five focused tabs:

| Mobile Tab | Best Used For | Desktop Counterpart |
| --- | --- | --- |
| **Feed** | Catching up on completed milestones and clearing pending approval cards in seconds. | [Supervision](#/docs/three-calm-rooms) timeline & [Copilot](#/docs/copilot-guide) Outbox |
| **Team** | Checking at a glance whether \`Boss\` and your specialist \`Bots\` are active, waiting, or idle. | [Boss & Specialist Bots](#/docs/boss-and-specialist-bots) roster |
| **Chats** | Sending a new goal to Boss or replying inside an active Group Room discussion. | [Group Rooms & Shared Board](#/docs/group-rooms-and-shared-board) |
| **Work** | Reading finished research briefs, browsing project folders, and reviewing mobile-formatted Git diffs. | [Work](#/docs/three-calm-rooms) room canvas |
| **Ops** | Opening a live remote terminal, checking desktop health, or tapping Emergency Pause. | Workspace health & safety controls |

## Approving Pending Items in One Tap

Whenever an assistant finishes an Outbox email draft or passes every test on a code branch and awaits merge sign-off, an approval card appears right at the top of **Feed**:

1. Tap the card to inspect the plain-language summary and preview (such as the drafted email body or changed file lines).
2. Tap **Approve** (optionally guarded by Face ID or fingerprint confirmation so nothing triggers accidentally in your pocket) or **Request Changes** with a quick note.
3. Have several routine checks waiting at once? Review the grouped summary and approve them together so your desktop team keeps moving smoothly while you are out.

## Browsing Files, Git Changes & Remote Terminal

You do not need to pull a laptop out of your backpack just to verify a quick detail:

- **Inside Work**: Read newly generated reports end to end, browse your workspace folder tree, and scroll clean green-and-red Git diffs tailored for portrait reading from [Coding](#/docs/coding-guide).
- **Inside Ops**: Open a live remote terminal session running directly on your desktop to check a process, run a quick command, or trigger the 1-tap **Emergency Pause** switch for active [Quant](#/docs/quant-guide) workflows.

> [!TIP]
> Stepping onto a subway or elevator with spotty reception? Custos Mobile reconnects seamlessly as soon as signal returns without losing your scroll position or unsent message draft.`,
  },
  {
    slug: 'workbenches-and-addons',
    chapterId: 'extensions-and-care',
    chapterTitle: '05. Extensions, Performance & FAQ',
    title: 'Workbenches & Add-ons',
    summary:
      'Turn Workbenches on or off anytime without losing saved history, connect external tools like GitHub, Linear, and literature catalogs, and borrow cloud GPUs for heavy runs.',
    mascot: '/mascots/amethyst-owl.webp',
    accent: 'lavender',
    readMinutes: 5,
    markdown: `Your work evolves from season to season: one month you may only want calm daily planning and writing, and the next month you might kick off a data-heavy research study. Custos lets you turn capabilities on and off cleanly without ever cluttering your workspace or risking saved work.

## Turning Workbenches On or Off Without Losing Data

Open **Settings > Workbenches** anytime to enable or hide any of the four topics ([Copilot](#/docs/copilot-guide), [Coding](#/docs/coding-guide), [Research](#/docs/research-guide), and [Quant](#/docs/quant-guide)):

- **When you turn a Workbench off**: Its specialized toolbar controls and topic \`Bots\` tuck away immediately, freeing background resources and simplifying your interface.
- **Nothing is ever deleted**: Every project, reading collection, notebook, and conversation from that Workbench stays safely on your disk. Flip it back on weeks or months later and everything picks right back up where you left off.

## Connecting External Tools You Already Rely On

Custos plugs thoughtfully into your existing workflow through optional connectors you control:

| Connector Family | Supported Everyday Tools | How It Helps Inside Custos |
| --- | --- | --- |
| **Code & Issue Tracking** | GitHub, GitLab, Linear | Pull assigned issues into Coding, link verified branches, and prepare pull requests for your approval. |
| **Scholarly & Literature Services** | ArXiv, OpenAlex, PubMed, local PDF folders | Search real academic papers, fetch open-access PDFs, and cross-check bibliography details in Research. |
| **Schedule & Communications** | Calendar & Mail integrations | Check open time slots for daily planning and stage replies inside Copilot's safe Outbox. |

> [!NOTE]
> Every external integration honors the same rules described in [Approvals & Privacy](#/docs/approvals-and-privacy): reading context happens within scopes you grant, while external writes or messages always wait for your sign-off.

## Borrowing Cloud GPUs When Heavy Jobs Need Extra Power

Your everyday laptop stays cool for 95% of tasks — and when a large Python analysis in **Research** or a wide historical simulation in **Quant** needs serious compute power, you do not have to migrate your project elsewhere:

1. Link a remote compute session from **Google Colab**, **Kaggle**, or your own remote GPU workstation under **Compute Add-ons**.
2. Run heavy notebook cells or batch jobs on the remote GPU while charts, tables, and outputs stream straight back into your local Custos workspace.
3. Automatic progress checkpoints save along the way — so even if a free cloud GPU session times out mid-run, you can resume cleanly from the latest checkpoint instead of starting over.`,
  },
  {
    slug: 'quiet-and-battery-friendly',
    chapterId: 'extensions-and-care',
    chapterTitle: '05. Extensions, Performance & FAQ',
    title: 'Quiet, Cool & Battery-Friendly',
    summary:
      'How Custos stays silent and easy on laptop battery life — instant event updates with zero background polling, automatic hibernation after 10 idle minutes, and safe 1-click cache cleanup.',
    mascot: '/mascots/sage-owl.webp',
    accent: 'mint',
    readMinutes: 4,
    markdown: `An app you keep open all day should never spin up your laptop fans while you are just reading a document, nor drain half your battery at a coffee shop. Custos is engineered from the ground up to respect your computer's memory, battery, and quiet focus.

## Instant Event Updates Without Background Polling

Many desktop apps waste battery by constantly waking up every second to ask whether files changed or background jobs finished. Custos takes a calmer, event-driven approach:

- **Near-zero idle footprint**: When you are reading or thinking and no tasks are actively running, Custos rests completely still without burning background CPU cycles.
- **Immediate updates when something finishes**: The instant a test suite completes or a draft lands in your Outbox, the update pushes directly to [Supervision](#/docs/three-calm-rooms) and [Custos Mobile](#/docs/mobile-on-the-go) with zero lag.

## Automatic Hibernation After 10 Idle Minutes

Opening several isolated branches in [Coding](#/docs/coding-guide) or multiple Python notebooks in [Research](#/docs/research-guide) should never leave forgotten helper processes hogging your RAM all afternoon:

| Session Activity State | What Custos Does Automatically | What You Experience |
| --- | --- | --- |
| **Actively in use** | Terminals and Python notebooks stay warm for instant responses. | Smooth, snappy interactive work. |
| **Idle for 10 minutes** | Custos snapshots session state and puts idle helper processes to sleep, returning memory to your OS. | Your laptop stays cool with plenty of RAM free for browsers and design tools. |
| **Clicked again later** | Wakes the session seamlessly with your history and saved outputs intact. | You pick right up without noticing it ever rested. |

## Safe 1-Click Cache Cleanup That Protects Unsaved Work

Over weeks of building projects, running notebooks, and previewing large files, temporary caches naturally grow on disk. Whenever you want to reclaim storage space, open **Settings > Workspace Care** and click **Clean Temporary Cache**:

1. Custos calculates exactly how much disk space can be freed from expired logs, temporary build artifacts, and discarded candidate branches.
2. **Unsaved work is strictly off-limits**: Active branches with unmerged edits, pending Outbox drafts, open notebooks, and your core workspace database are automatically protected and never touched.
3. Review the plain-English breakdown and confirm in one click to reclaim gigabytes safely.

> [!TIP]
> Glance at the subtle resource meter in the footer of **Supervision** (or the \`Ops\` tab on your phone) anytime to check live memory usage and hibernated session counts.`,
  },
  {
    slug: 'recording-product-clips',
    chapterId: 'extensions-and-care',
    chapterTitle: '05. Extensions, Performance & FAQ',
    title: 'Recording Product Clips',
    summary:
      'A quick, practical guide for recording crisp screen loops of Custos (16:10 desktop and 9:19.5 mobile) and dropping .webm / .mp4 files straight into the website showcase frames.',
    mascot: '/mascots/blossom-owl.webp',
    accent: 'peach',
    readMinutes: 4,
    markdown: `The Custos website includes pre-sized video showcase frames across the home page and **Showcase** gallery for both desktop and mobile workflows. Until real recordings are added, each frame displays an interactive preview card — and the moment you drop matching video files into place, the website plays your real screen loops automatically.

## Aspect Ratios & Resolution Targets

Keeping every short loop (ideally 8 to 15 seconds) at consistent dimensions ensures text and interface details look razor-sharp without black bars:

| Target Frame | Aspect Ratio | Recommended Resolution | Quick Visual Prep Tip |
| --- | --- | --- | --- |
| **Desktop Frame** | \`16:10\` | \`1920 x 1200\` at 60 fps | Use Custos's default dark theme, hide desktop clutter, and size the app window cleanly to a 16:10 canvas. |
| **Mobile Frame** | \`9:19.5\` | \`886 x 1920\` at 60 fps | Record straight from an iOS/Android portrait screen capture or the desktop mobile preview frame. |

## Three Tips for Smooth, Easy-to-Follow Loops

1. **Tell one clear micro-story per clip**: Focus each recording on a single moment — such as switching across the [Three Calm Rooms](#/docs/three-calm-rooms), picking the winning patch in [Coding](#/docs/coding-guide), or tapping **Approve** on [Custos Mobile](#/docs/mobile-on-the-go).
2. **Move deliberately and pause on the payoff**: Glide the cursor smoothly and hold for roughly one second when checks turn green so viewers can read the outcome comfortably.
3. **Return near your starting view**: Ending on a calm resting state makes silent auto-looping playback feel seamless.

## Exporting \`.webm\` & \`.mp4\` Into the Website Clips Folder

Showcase frames play silent, auto-looping video using \`.webm\` (for lightweight fast loading) alongside \`.mp4\` (for broad Safari and iOS compatibility). With \`ffmpeg\` installed, convert any raw \`.mov\` capture in two quick commands:

\`\`\`bash
# Export a 16:10 desktop loop (1920x1200 @ 60fps, muted)
ffmpeg -y -i raw-capture.mov -vf "fps=60,scale=1920:1200" -an public/clips/rooms-spatial-trio.webm
ffmpeg -y -i raw-capture.mov -vf "fps=60,scale=1920:1200" -an public/clips/rooms-spatial-trio.mp4
\`\`\`

Drop both exported files into the website's \`public/clips/\` folder using the slot filename (for example \`rooms-spatial-trio\`, \`wb-coding-worktree-race\`, or \`mobile-qr-pair-batch-hitl\`) and refresh your browser to preview immediately.

> [!TIP]
> Visit the **Showcase** page on the website to view every reserved slot name along with a suggested three-step shot list for each clip.`,
  },
  {
    slug: 'faq-and-tips',
    chapterId: 'extensions-and-care',
    chapterTitle: '05. Extensions, Performance & FAQ',
    title: 'FAQ & Everyday Tips',
    summary:
      'Straightforward answers to common questions about working offline, switching AI providers, backing up your local workspace, unpairing a lost phone, and daily keyboard shortcuts.',
    mascot: '/mascots/amber-owl.webp',
    accent: 'amber',
    readMinutes: 5,
    markdown: `Here are clear, quick answers to the questions people ask most when making Custos part of their daily routine, followed by handy keyboard shortcuts.

## Working Offline & Switching AI Providers

### Can I use Custos without an internet connection?

Yes. Because your projects, notes, reading collections, and workspace history live directly on your computer, you can browse, write, and inspect your work anytime offline. Pair Custos with a local model through Ollama or LM Studio (see [Install & First Run](#/docs/install-and-first-run)) to keep full AI assistance running on flights or anywhere without Wi-Fi.

### What happens if I switch from one AI provider to another?

Your workspace history is completely independent of any single AI company. You can switch between Claude, OpenAI, Gemini, or local offline models whenever you like — your projects, pinned deliverables, and [Boss & Specialist Bots](#/docs/boss-and-specialist-bots) context remain intact. You can even mix two providers at once during a candidate race in [Coding](#/docs/coding-guide).

## Backing Up Data & Managing Mobile Access

### How do I back up my Custos workspace?

Everything Custos stores lives inside the local workspace folder you chose on your computer. Simply include that folder in your regular backup routine — such as macOS Time Machine, Windows File History, an encrypted external SSD, or your private backup tool. Moving to a new computer is as easy as copying that folder over and pointing Custos to it.

### What if I replace or lose a paired phone?

Open **Settings > Paired Devices** on your desktop and click **Unpair** beside the old phone. Its access is revoked immediately so it can no longer connect or receive notifications — learn more in [Pair Your Phone](#/docs/pair-your-phone).

## Everyday Keyboard Shortcuts

| Action | macOS Shortcut | Windows / Linux Shortcut |
| --- | --- | --- |
| Open quick search & command palette | \`Cmd + K\` | \`Ctrl + K\` |
| Switch to **Work** room | \`Cmd + 1\` | \`Ctrl + 1\` |
| Switch to **Team** room | \`Cmd + 2\` | \`Ctrl + 2\` |
| Switch to **Supervision** room | \`Cmd + 3\` | \`Ctrl + 3\` |
| Jump straight to pending approvals | \`Cmd + Shift + A\` | \`Ctrl + Shift + A\` |
| Toggle built-in terminal drawer | \`Cmd + J\` | \`Ctrl + J\` |

> [!TIP]
> Press \`Cmd + K\` (or \`Ctrl + K\`) from anywhere in Custos — or right here on the website — to jump directly to any room, topic, or documentation guide in a split second.`,
  },
];
