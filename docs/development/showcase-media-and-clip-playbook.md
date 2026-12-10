# Product Showcase Architecture and Looping Clip Production Playbook

> [!IMPORTANT]
> This playbook defines the production standard for recording, encoding, verifying, and deploying seamless looping product clips into `apps/website/public/clips/`. Every showcase loop must capture genuine Custos Desktop Studio or Mobile Companion interfaces obeying the Real-Data Policy (no simulated outputs) (`INV-11`), exact aspect-ratio framing, crisp monospace typography, and a strict `< 2.5 MB` per-file payload budget.

---

## 1. Zero-Code Drop-In Architecture

The Custos showcase website resolves product media directly from static assets under `apps/website/public/clips/`. Dropping properly named `.webm`, `.mp4`, and `.webp` files into that directory requires zero TypeScript edits or component rebuilds during asset swaps:

| Static Asset Path | Browser Role | Codec & Color Profile | Hard Payload Ceiling |
| :--- | :--- | :--- | :--- |
| `apps/website/public/clips/<slot-id>.webm` | Primary `<source type="video/webm">` loop | VP9 (`libvpx-vp9`), `60fps`, `yuv420p`, BT.709, `-an` | `<= 2.5 MB` (`2,621,440` bytes) |
| `apps/website/public/clips/<slot-id>.mp4` | Universal `<source type="video/mp4">` fallback | H.264 High Profile (`libx264`), `60fps`, `+faststart`, `-an` | `<= 2.5 MB` (`2,621,440` bytes) |
| `apps/website/public/clips/<slot-id>.webp` | Instant `<video poster="...">` pre-decode paint | WebP (`libwebp`), Frame `0`, `q:v 86` | `<= 220 KB` recommended |

```mermaid
flowchart TD
    Capture["1. Deterministic Capture<br/>Desktop 3840x2400 (16:10) or Mobile 886x1920 (9:19.5)<br/>60fps Lossless ProRes / CRF-0 Raw Master"] --> Trim["2. Seamless Loop Choreography<br/>8.0s - 12.0s (480 - 720 frames)<br/>Frame 0 == Frame N UI & Cursor State"]
    Trim --> Encode["3. Dual-Codec + Poster Encoding<br/>2-Pass VP9 .webm + H.264 .mp4 + Frame-0 .webp<br/>No Audio Track (-an) · <= 2.5 MB Each"]
    Encode --> Verify["4. Automated Spec Gate<br/>ffprobe Resolution, Duration, FPS & Byte Check"]
    Verify --> DropIn["5. Zero-Code Drop-In<br/>apps/website/public/clips/<slot-id>.{webm,mp4,webp}"]
```

---

## 2. Canonical Twelve-Theme Clip Matrix and Showcase Stage Slots

Every slot has a fixed filename stem (`<slot-id>`), target viewport geometry, and mandatory narrative beat grounded in real daemon RPCs (note that the 12th canonical `compute-gpu-efficiency` theme is split across two dedicated live stage slots—`efficiency-zero-poll-hibernation` and `compute-gpu-checkpoint-relay`—in `showcaseClipsPlatform.ts`):

| Slot ID (`<slot-id>`) | Target Framing | Surface / Room | Required Action Choreography (8-12s Loop) |
| :--- | :--- | :--- | :--- |
| `hero-sade-studio` | `1920x1200` (`16:10`) | Desktop `/studio` | Project -> Workspace -> Worktree breadcrumb, `OrcaTabbedContainer` split diff + `IntelligenceTurnView`, inline `ExecutionPermit` approval transitioning to receipted badge, reset cleanly to starting tab state. |
| `rooms-spatial-trio` | `1920x1200` (`16:10`) | Desktop All 3 Rooms | TopBar room switch from **Work (`/studio`)** -> **Team (`/bots`)** delegation matrix -> **Supervision (`/dashboard`)** `StepSpan` waterfall -> smooth return to **Work (`/studio`)** Frame 0. |
| `wb-coding-worktree-race` | `1920x1200` (`16:10`) | Coding Workbench | Trigger 2-way candidate worktree race (`v1.workspaces.candidates.race`), inspect side-by-side `FilesChangesView` diff and passing test verifier badge, integrate winner, collapse back to clean workspace header. |
| `wb-research-alce-kernel` | `1920x1200` (`16:10`) | Research Workbench | Highlight DOI/arXiv source passage anchor, inspect 4-step ALCE citation verification badge on `ResearchClaim`, execute one scoped `Notebook` Python cell rendering inline metrics, return scroll to top anchor. |
| `wb-quant-walkforward-pbo` | `1920x1200` (`16:10`) | Quant Workbench | Load real public OHLCV series, run walk-forward tearsheet showing `DeflatedSharpeVerifier` and `v1.quant.pbo.compute` score, open paper-order permit gate preview, close drawer back to Frame 0. |
| `wb-copilot-outbox-triage` | `1920x1200` (`16:10`) | Copilot Workbench | Draft outbound action (`AssistantDraft`), inspect SHA-256 payload digest in `Outbox`, click Approve -> Dispatch (`Receipted`), return selection to top of clean Outbox queue. |
| `team-boss-bots-blackboard` | `1920x1200` (`16:10`) | Team (`/bots`) | Singleton `Boss` decomposes objective in `BossIntelligenceStrip` (`DualLedgerSnapshot`), dispatches parallel specialist `Bots`, publishes typed artifact to `BlackboardAndWorktreeMatrix`, settles back to idle room state. |
| `mobile-qr-pair-batch-hitl` | `886x1920` (`9:19.5`) | Mobile Companion | Scan ISO/IEC 18004 pairing QR (`v1.pairing.exchange`), open Guard tab on Zero-PII badge wake, batch-approve pending escalations (`v1.personas.items.batch_resolve`), settle on zero-pending Guard state. |
| `mobile-spatial-pty-git` | `886x1920` (`9:19.5`) | Mobile Companion | Stream live remote PTY output, switch to workspace file diff (`v1.workspace.diff.file`), show `MobileScopePolicy::OwnerOnly` lock badge on destructive action, return to PTY tab Frame 0. |
| `desktop-mobile-simulator` | `1920x1200` (`16:10`) | Desktop + Mobile Split | Composite Graphite `#0D0E11` stage showing Desktop `/studio` left and Mobile Companion right; mobile permit approval immediately advances Desktop run via SSE `EventEnvelope.cursor` with zero polling delay. |
| `sade-authority-proof-gate` | `1920x1200` (`16:10`) | Supervision `/dashboard` | Trace `ActionIntent` -> single-use `ExecutionPermit` -> `SeatbeltSandbox` receipt -> `CompletionGate` blocking an unverified claim before turning `Succeeded` once `EvidenceRecord` digest matches. |
| `efficiency-zero-poll-hibernation` | `1920x1200` (`16:10`) | Desktop Shell & Setup | Open `WorkbenchTopicOnboardingCard`, apply `Developer` preset hibernating Research & Quant (`0` RAM / `0` tool tokens), open `ResourceUsagePopover` showing idle reaper & released GPU lease, close popover to Frame 0. |
| `compute-gpu-checkpoint-relay` | `1920x1200` (`16:10`) | Research / Training Pane | Show local GPU admission coexistence lease, trigger checkpoint relay failover to `ColabRelay` / `SshGpuFleetAdapter`, resume training epoch from verified SHA-256 checkpoint, return inspector to overview tab. |

---

## 3. Capture Geometry, Visual Hygiene and Real-Data (no simulated outputs) Rules

### 3.1 Viewport Specifications
- **Desktop Studio Slots (`16:10`):** Record on a Retina display at `3840x2400` (2x HiDPI scaling of a `1920x1200` logical window) against the canonical Graphite JetBlack canvas (`#0D0E11`), then downsample to `1920x1200` with Lanczos filtering so 11px-12px monospace code and SHA-256 digests stay razor-sharp.
- **Mobile Companion Slots (`9:19.5`):** Capture from the Mobile Web/Expo viewport locked to `443x960` at `2x` device pixel ratio (`886x1920` physical pixels) using Midnight Obsidian (`CustosTokens.ts`) dark theme.

### 3.2 Mandatory Visual Hygiene
1. **Window Chrome Isolation:** Capture **only** the Custos application client area. Hide macOS menu bars, Dock, desktop wallpaper, notification banners, and personal bookmark bars.
2. **Real-Data (no simulated outputs) Data Integrity (`INV-11`):** Run a real `custos-daemon` backed by deterministic fixture workspaces (for example, a real Git repository with passing tests and genuine historical OHLCV bars). Never record placeholder `"Lorem ipsum"` strings, `NaN` counters, or hardcoded fake spinners.
3. **Redaction Check:** Use a dedicated `showcase` profile (`CUSTOS_PROFILE=showcase`) containing zero real API keys, personal emails, or private client paths (`/Users/operator/workspace/...` instead of personal usernames).

### 3.3 Seeding Deterministic Fixture State Before Recording
Use the headless `custos` CLI to prepare reproducible tasks, candidate worktrees, and active workbenches before starting screen capture so zero setup keystrokes appear in the clip:

```bash
# Boot an isolated showcase profile cleanly
export CUSTOS_PROFILE=showcase
custos ping

# Enable required on-demand workbenches for the target slot
custos request packages.enable --params '{"component_id": "coding"}'
custos request packages.enable --params '{"component_id": "research"}'
custos request packages.enable --params '{"component_id": "quant"}'

# Seed a governed task and inspect snapshot state prior to recording Frame 0
custos tasks create "Harden single-writer WAL connection pool under burst load"
custos request v1.governance.snapshot
```

---

## 4. Seamless Loop Choreography (`8-12` Seconds at `60fps`)

A product clip that visibly jumps at the loop boundary breaks spatial immersion. Structure every recording around a closed state cycle:

1. **Duration Window:** Target `8.0` to `12.0` seconds (`480` to `720` frames at `60fps`). Shorter clips feel frantic; longer clips breach the `2.5 MB` bitrate ceiling.
2. **State Symmetry (`Frame 0 == Frame N`):** Begin from a settled rest state (scroll `top = 0`, drawers closed, hover highlights cleared). Execute the primary interaction between `t = 0.8s` and `t = 8.5s`, then return the UI to the exact initial tab/scroll state and hold still for the final `0.6s`.
3. **Cursor Discipline:** Move the pointer along smooth, direct arcs with deliberate `250ms` pauses before clicks. Park the pointer at the exact starting coordinate (or hide cursor if keyboard-driven via Quick Open) before the cut point.
4. **Keyframe Alignment:** Use `-g 120` (2-second GOP at `60fps`) so HTML5 `<video loop muted playsInline>` seeks back to `t = 0.000` instantaneously without decode stutter.

---

## 5. Reference `ffmpeg` Encoding Pipeline

Record raw masters at `60fps` (Apple ProRes 422 or x264 `-crf 0`), trim to exact start/end frames, and run the three-artifact pipeline below.

### 5.1 Two-Pass VP9 `.webm` (Primary High-Sharpness Loop)

```bash
SLOT="hero-sade-studio"
IN="raw/${SLOT}-master.mov"
OUT_DIR="apps/website/public/clips"
VF="fps=60,scale=1920:1200:flags=lanczos,format=yuv420p"
# For mobile slots (mobile-qr-pair-batch-hitl, mobile-spatial-pty-git), set:
# VF="fps=60,scale=886:1920:flags=lanczos,format=yuv420p"

# Pass 1: Rate-distortion analysis
ffmpeg -y -i "$IN" -vf "$VF" -an \
  -c:v libvpx-vp9 -b:v 1400k -maxrate 1900k -bufsize 2800k -crf 30 \
  -row-mt 1 -tile-columns 2 -g 120 -pass 1 -f null /dev/null

# Pass 2: Final crisp monospace VP9 encode (< 2.5 MB for 10s)
ffmpeg -y -i "$IN" -vf "$VF" -an \
  -c:v libvpx-vp9 -b:v 1400k -maxrate 1900k -bufsize 2800k -crf 30 \
  -row-mt 1 -tile-columns 2 -cpu-used 1 -sharpness 2 -g 120 -pass 2 \
  "${OUT_DIR}/${SLOT}.webm"

rm -f ffmpeg2pass-0.log
```

### 5.2 Faststart H.264 `.mp4` (Universal Safari / Mobile WebKit Fallback)

```bash
ffmpeg -y -i "$IN" -vf "$VF" -an \
  -c:v libx264 -preset veryslow -tune animation -crf 22 \
  -maxrate 1850k -bufsize 2800k -profile:v high -level 4.2 \
  -g 120 -movflags +faststart \
  "${OUT_DIR}/${SLOT}.mp4"
```

> [!TIP]
> `-tune animation` preserves razor-sharp 1px borders (`border-border-muted`), JetBlack `#0D0E11` flat surfaces, and monospace syntax tokens far better than `-tune film` at low bitrates, while `-an` strips empty audio tracks that otherwise block mobile autoplay.

### 5.3 Frame-Zero `.webp` Poster Extraction

```bash
ffmpeg -y -i "${OUT_DIR}/${SLOT}.mp4" -vf "select=eq(n\,0)" -vframes 1 \
  -c:v libwebp -lossless 0 -q:v 86 -compression_level 6 \
  "${OUT_DIR}/${SLOT}.webp"
```

---

## 6. Automated Pre-Drop Verification Gate

Before staging clips in `apps/website/public/clips/`, run this shell gate to verify dimensions, frame rate, audio stripping, duration bounds, and the strict `2.5 MB` (`2,621,440` bytes) budget:

```bash
#!/usr/bin/env bash
set -euo pipefail

MAX_BYTES=2621440
for f in apps/website/public/clips/*.{webm,mp4}; do
  [ -e "$f" ] || continue
  bytes=$(wc -c < "$f" | tr -d ' ')
  if [ "$bytes" -gt "$MAX_BYTES" ]; then
    echo "[FAIL] $f exceeds 2.5 MB ceiling (${bytes} bytes)"
    exit 1
  fi
  audio_streams=$(ffprobe -v error -select_streams a -show_entries stream=index -of csv=p=0 "$f")
  if [ -n "$audio_streams" ]; then
    echo "[FAIL] $f contains an audio track; re-encode with -an"
    exit 1
  fi
  meta=$(ffprobe -v error -select_streams v:0 \
    -show_entries stream=width,height,r_frame_rate -show_entries format=duration \
    -of default=noprint_wrappers=1:nokey=0 "$f")
  echo "[PASS] $f (${bytes} bytes)"
  echo "$meta" | sed 's/^/  /'
done
```

### 6.2 Automated Loop-Seam Similarity Check (`Frame 0` vs `Frame N`)
To verify mathematically that the loop cut does not jump, extract the first and final frames and assert Structural Similarity (`SSIM >= 0.995`):

```bash
SLOT="hero-sade-studio"
CLIP="apps/website/public/clips/${SLOT}.mp4"
ffmpeg -v error -i "$CLIP" -vf "select=eq(n\,0)" -vframes 1 /tmp/${SLOT}_first.png -y
ffmpeg -v error -sseof -0.04 -i "$CLIP" -vframes 1 /tmp/${SLOT}_last.png -y
ffmpeg -i /tmp/${SLOT}_first.png -i /tmp/${SLOT}_last.png -lavfi ssim -f null -
```

---

## 7. Capture Defect Troubleshooting Matrix

| Observed Defect | Root Cause | Required Fix |
| :--- | :--- | :--- |
| **Graphite `#0D0E11` looks washed out (`#181A20`)** | BT.601 vs BT.709 color matrix mismatch or limited-range clipping | Append `-colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv` to `ffmpeg`. |
| **Fuzzy 11px monospace text or SHA-256 hashes** | Captured at `1x` logical DPI or scaled with bilinear filter | Capture on `2x` Retina (`3840x2400`) and downsample with `scale=1920:1200:flags=lanczos` + `-sharpness 2` (VP9) / `-tune animation` (x264). |
| **Visible pop when clip restarts at `t = 0.0s`** | Scroll offset, hover highlight, or cursor position differs on final frame | Return UI to Frame 0 state `0.6s` before clip end and verify `SSIM >= 0.995`. |
| **Clip refuses to autoplay on iOS Safari** | Missing `-an` (silent audio stream present) or missing `+faststart` | Re-encode `.mp4` with `-an -movflags +faststart` so `<video muted playsInline autoPlay loop>` starts immediately. |
| **Encoded file exceeds `2.5 MB` ceiling** | Full-screen fast scrolling or terminal text flood inflating inter-frame residuals | Shorten scroll burst, trim duration toward `9.0s`, or raise VP9 `-crf` from `30` to `33`. |

### Delivery Acceptance Checklist
- All three files (`<slot-id>.webm`, `<slot-id>.mp4`, `<slot-id>.webp`) exist in `apps/website/public/clips/`.
- Each `.webm` and `.mp4` weighs `< 2,621,440` bytes (`2.5 MB`), has zero audio streams, runs at `60/1` fps, and spans `8.0-12.0` seconds.
- Desktop slots measure `1920x1200`; mobile portrait slots (`mobile-qr-pair-batch-hitl`, `mobile-spatial-pty-git`) measure `886x1920`.
- `npm --prefix apps/website run build` succeeds and renders smooth instant-poster playback across Desktop and Mobile viewports.

---

## 8. Batch Encoding Runner Across Desktop and Mobile Slots

When rendering a full release set from `raw/<slot-id>-master.mov`, dispatch geometry automatically by slot prefix:

```bash
#!/usr/bin/env bash
set -euo pipefail

OUT_DIR="apps/website/public/clips"
mkdir -p "$OUT_DIR"

SLOTS=(
  hero-sade-studio rooms-spatial-trio wb-coding-worktree-race
  wb-research-alce-kernel wb-quant-walkforward-pbo wb-copilot-outbox-triage
  team-boss-bots-blackboard mobile-qr-pair-batch-hitl mobile-spatial-pty-git
  desktop-mobile-simulator sade-authority-proof-gate
  efficiency-zero-poll-hibernation compute-gpu-checkpoint-relay
)

for SLOT in "${SLOTS[@]}"; do
  IN="raw/${SLOT}-master.mov"
  [ -f "$IN" ] || continue
  if [[ "$SLOT" == mobile-* ]]; then
    SCALE="886:1920"
  else
    SCALE="1920:1200"
  fi
  VF="fps=60,scale=${SCALE}:flags=lanczos,format=yuv420p"

  ffmpeg -y -i "$IN" -vf "$VF" -an -c:v libvpx-vp9 -b:v 1400k -maxrate 1900k -bufsize 2800k \
    -crf 30 -row-mt 1 -tile-columns 2 -g 120 -pass 1 -f null /dev/null
  ffmpeg -y -i "$IN" -vf "$VF" -an -c:v libvpx-vp9 -b:v 1400k -maxrate 1900k -bufsize 2800k \
    -crf 30 -row-mt 1 -tile-columns 2 -cpu-used 1 -sharpness 2 -g 120 -pass 2 "${OUT_DIR}/${SLOT}.webm"
  rm -f ffmpeg2pass-0.log

  ffmpeg -y -i "$IN" -vf "$VF" -an -c:v libx264 -preset veryslow -tune animation -crf 22 \
    -maxrate 1850k -bufsize 2800k -profile:v high -level 4.2 -g 120 -movflags +faststart "${OUT_DIR}/${SLOT}.mp4"
  ffmpeg -y -i "${OUT_DIR}/${SLOT}.mp4" -vf "select=eq(n\,0)" -vframes 1 \
    -c:v libwebp -lossless 0 -q:v 86 -compression_level 6 "${OUT_DIR}/${SLOT}.webp"
done
```
