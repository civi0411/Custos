# Desktop UI verification

## Scope and evidence

This pass inventories all 306 files under `apps/desktop/ui/src` (185 TSX, 111 TS, nine CSS and one SVG). No TS/TSX file exceeds the 600-line ceiling. The whole desktop frontend compiles; semantic source review concentrated on shell navigation, workspace identity, account routing, management dialogs, notebook interchange, supervision metrics and history. This is not a claim that every control or backend effect has been exercised.

Existing uncommitted edits and deletions were preserved. No commit, push, dependency installation or Rust source change was made. The follow-up corrects the desktop Tauri launcher and frontend hook configuration.

## Repairs

| Area | Verified problem | Result |
| --- | --- | --- |
| Settings navigation | `openSettings` canonicalized local/runtime aliases to connections before the view could select Local AI | Preserve requested aliases; diagnostics selects the daemon pane |
| Activity rail | Connections opened Settings while its own pressed state stayed false | Connections and Settings entry states are mutually exclusive |
| Capabilities and skills dialogs | Focus remained behind overlays; icon close buttons and search fields lacked names | Native modal dialogs isolate background interaction, provide names, handle Escape without closing parent Settings, and restore trigger focus |
| Skills loading | `allSettled` failures silently became an empty catalog | Show rejected request errors |
| Account routing | Name/email-based deduplication hid distinct daemon account IDs and could replace an active account with a larger inactive catalog | Preserve every daemon account route; model presentation retains existing grouping |
| Workspace hierarchy | A secondary checkout's shared `repo_path` could overwrite the primary path lookup | Physical checkout paths take precedence; regression tests retain exact primary/secondary IDs |
| Worktree selection in the live project tree | A colliding workspace ID could mark more than one physical checkout active and produce duplicate React keys | When the resolved workspace has a path, selection now follows that exact checkout path; workspace/worktree render keys include normalized paths, repeated detected repository paths are collapsed, and click resolution prefers the physical path |
| Single-repository navigation | When the opened project root and its only repository were the same checkout, the sidebar repeated the same name as both project and repository | Collapse that identical-path project wrapper, keep the repository/worktree hierarchy, and retain Add Repository on the repository row |
| Worktree labels | Secondary branch names that already ended with the checkout directory repeated that directory on the metadata line | Hide only the redundant leaf path; retain distinct checkout paths and the complete path in the row tooltip |
| Bots empty state | Center guidance pointed to a roster that could remain collapsed while the Bots tab was selected | Selecting a Bots tab automatically expands the shared Bots & Rooms roster; the user can collapse it again afterward |
| Workspace startup | Missing detection could synthesize a root using stale local project path data | No synthetic tree before canonical workspace/detection; fallback uses the active workspace path |
| Notebook import | Invalid source values were coerced into code; foreign execution counts appeared as local history; unsupported raw cells disappeared | Validate all cells before replacing edits, reject unsupported cells, clear execution counts and attach local session/index metadata; ignore file reads after scope changes |
| Notebook export | Stream export appended newlines; notebook format 4.5 cells lacked IDs | Preserve exact source/stream bytes represented by strings and emit cell IDs |
| Supervision | Empty state showed 100% success and unfinished runs counted as successes; telemetry total could say zero beside four journal records | Calculate rate from known terminal outcomes, show an em dash without outcomes, label/count loaded executions and label fleet-wide findings |
| Quant history | Quant was absent from the history filter and reopening a supervised Quant session selected Copilot | Preserve Quant lens on reopening and expose its history filter |

## Verification results

- `npm --prefix apps/desktop/ui run build`: passed, with no TypeScript errors or bundler warnings.
- `node tests/desktop/canvas-smoke.mjs`: 72 passed, zero failed; 29 regression cases added to the original 43.
- `node tests/desktop/model-catalog-smoke.mjs`: six passed, zero failed.
- `node --test tests/desktop/canvas-smoke.mjs tests/desktop/model-catalog-smoke.mjs xtask/scripts/checks-smoke.mjs`: 80 passed, zero failed (72 canvas, six catalog, two guard checks).
- `npm --prefix apps/desktop/ui run tauri -- --version`: passed. A real CLI hook probe confirms its working directory and exits deliberately before native compilation or launch.
- `git diff --check`: passed.
- Browser: opened Engineering, Research, Copilot and Quant lenses plus Supervision; navigated all ten Settings sections; loaded actual capabilities and skills; checked modal Escape and trigger-focus restoration. Inspected the dashboard at the default narrow viewport and 1440 × 900 desktop viewport.
- Screenshot: `/private/tmp/custos-ui-supervision.jpg`.

## Limits and remaining work

- Removed the stale desktop `build:mobile` script after confirming no caller and a nonexistent Vite configuration. Mobile is owned by the separate Expo package at `apps/mobile/ui`; this pass does not claim a mobile build or redirect the desktop command to a different product.
- Full native application lifecycle/browser smoke was not run: the available script requires an already running native test profile with a CDP endpoint. Browser checks do not establish native lifecycle correctness.
- No agent dispatch, terminal command, kernel execution, provider login/disconnect, credential mutation, external communication or worktree creation was exercised. These need dedicated fixtures or a controlled end-to-end environment.
- Compilation and inventory cover the whole frontend; live control coverage is limited to the journeys above. Visual contrast, every modal, all error paths and every workbench resource remain outside that runtime coverage.
- The Vite development server required local-listener sandbox escalation. A context-provider hot update transiently triggered the error boundary; a full reload restored the application, and the final production build passed.

## Follow-up repairs

The follow-up reviewed async boundaries in the workspace slice, notebook, notes, file actions and Supervision, and repaired these additional issues:

| Area | Problem | Repair and evidence |
| --- | --- | --- |
| Desktop launcher | Runner resolved `apps/apps/desktop/native`; frontend hooks resolved `apps/ui` | Correct the runner paths and set hook prefixes relative to the actual `apps/desktop` hook directory. Tests run the CLI from a temporary caller directory and inspect its real hook working directory |
| Workspace polling | Changing active workspace recreated the initialization callback/effect; empty registries retained stale selections | Stable refresh callback reads current selection through a ref; canonical empty lists clear both active storage keys; out-of-order refresh tests preserve the latest list |
| Project detection/open | Startup or an older folder-open result could replace a newer project and select an old checkout; failed registry reads could trigger creation | Sequence/cancellation checks guard detection and post-refresh selections; registry read failure never means an empty registry authorizing registration |
| Notebook mutations | Late saves/resets/status reads updated another notebook; duplicate saves raced; a pending save could dispatch code after navigation | Invalidate operations on session/notebook/workspace changes; scope all post-await updates and locks; keep newer shared drafts and broadcast exact successful saves to peer views |
| Notebook keyboard access | Markdown editing required a double click | Add a labeled edit-text button |
| Notes | Autosave could clear newer edits, reselect an old note or create duplicate records after a lost response | Serialize saves, compare the accepted snapshot to current text/selection, retain drafts and stable new-note IDs, scope the editor by session, and guard list/history responses |
| Note teardown | An unawaited teardown save could race autosave and discard errors | Teardown retains the draft in the existing in-memory cache; regular autosave remains, and a browser unload warning covers unsaved/in-flight edits. No additional teardown RPC is sent |
| Notes feedback | Empty editor said Auto-saved; fields lacked accessible names; a list-refresh failure after save was described as a save failure | Show No note selected, label all fields, and distinguish persisted save success from subsequent refresh failure |
| File actions | A stage/discard response from the previous workspace could start a fresh old-tree load and supersede the new workspace request | Only reload the action's tree if its generation remains current |
| Supervision | Individual RPC failures became successful empty lists and falsely advanced the sync time | Preserve previously loaded data, report failed sources, retain failed-session rows under a partial-coverage warning, and advance sync time only on complete refresh |
| Navigation | Returning from Supervision dropped the working route and query | Restore the exact last working route; verified `/studio?view=tasks → dashboard → /studio?view=tasks` in the browser |

The follow-up browser session verified an honest empty workspace during startup, hydration, Supervision, exact-route restoration, and the Notes empty state and field labels at 1440 × 900 without writing notes. Screenshot: `/private/tmp/custos-ui-followup-notes.jpg`.

Deferred RPC fixtures exercise note/notebook save races, navigation while saving, kernel reset, workspace refresh ordering, startup/folder-open cancellation, partial Supervision failure and stale file-stage completion. These tests run actual extracted handlers, with mocked daemon boundaries; they do not constitute native/kernel/provider end-to-end execution.

Unsaved note drafts remain process-memory presentation buffers, as before. A browser unload warning is not durable crash recovery or a guarantee that native window closure can be intercepted; wait for a successful save before quitting the application. No new client persistence store was introduced.
