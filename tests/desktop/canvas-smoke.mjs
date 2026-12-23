import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import path from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import test from 'node:test';
const require = createRequire(new URL('../../apps/desktop/ui/package.json', import.meta.url));
const ts = require('typescript');
const source = fs.readFileSync(new URL('../../apps/desktop/ui/src/types/canvas.ts', import.meta.url), 'utf8');
const rightSidebarSource = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/shell/RightSidebar.tsx', import.meta.url), 'utf8');
const appTopBarSource = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/shell/AppTopBar.tsx', import.meta.url), 'utf8');
const actionIconSource = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/common/ActionIcon.tsx', import.meta.url), 'utf8');
const downSidebarSource = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/shell/DownSidebar.tsx', import.meta.url), 'utf8');
const runInspectorSource = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/workbenches/shared/run-inspector/RunWaterfallInspector.tsx', import.meta.url), 'utf8');
const appWorkspaceShellSource = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/shell/AppWorkspaceShell.tsx', import.meta.url), 'utf8');
const rootLayoutSource = fs.readFileSync(new URL('../../apps/desktop/ui/src/app/layout.tsx', import.meta.url), 'utf8');
const dashboardPageSource = fs.readFileSync(new URL('../../apps/desktop/ui/src/app/dashboard/page.tsx', import.meta.url), 'utf8');
const rightDockPanelsSource = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/shell/RightSidebarDockPanels.tsx', import.meta.url), 'utf8');
const codingDockPanelSource = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/shell/right-sidebar/CodingDockPanel.tsx', import.meta.url), 'utf8');
const dockPrimitivesSource = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/shell/right-sidebar/DockPrimitives.tsx', import.meta.url), 'utf8');
const filesChangesViewSource = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/workbenches/coding/FilesChangesPane/FilesChangesView.tsx', import.meta.url), 'utf8');
const liveRunSource = fs.readFileSync(new URL('../../apps/desktop/ui/src/context/app/scopedLiveRun.ts', import.meta.url), 'utf8');
const conversationPaneSource = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/chat/ConversationPane.tsx', import.meta.url), 'utf8');
const resourceContentSource = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/workbenches/ResourceContent.tsx', import.meta.url), 'utf8');
const orcaTabbedContainerSource = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/workbenches/OrcaTabbedContainer.tsx', import.meta.url), 'utf8');
const usagePopoverSource = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/shell/UsagePopover.tsx', import.meta.url), 'utf8');
const quotaStatusSource = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/shell/QuotaStatus.tsx', import.meta.url), 'utf8');
const resourceUsagePopoverSource = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/shell/ResourceUsagePopover.tsx', import.meta.url), 'utf8');
const appStatusBarSource = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/shell/AppStatusBar.tsx', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const exports = {};
vm.runInNewContext(compiled, { exports });
const { createCanvas, createCanvasFromPreset, canvasGroups, canvasReducer: reduce, reconcileCanvas, restoreCanvas } = exports;
const plain = value => JSON.parse(JSON.stringify(value));
test('right sidebar stays inline and never covers the canvas', () => {
  assert.match(rightSidebarSource, /style=\{\{ width: `min\(\$\{width\}px, max\(\$\{MIN_WIDTH\}px, 36vw\)\)` \}\}/);
  assert.match(rightSidebarSource, /className="relative flex h-full shrink-0 flex-col overflow-hidden/);
  assert.doesNotMatch(rightSidebarSource, /isDrawer|aria-modal|role="dialog"|absolute inset-y-0 right-0 z-50|aria-label="Close Right Sidebar" tabIndex=\{-1\}/);
  assert.doesNotMatch(rightSidebarSource, /inset-0 z-40 cursor-default/);
  assert.match(rightSidebarSource, /aria-label="Right Sidebar"/);
  assert.match(rightSidebarSource, /aria-label="Resize Right Sidebar"/);
  assert.doesNotMatch(rightSidebarSource, /Pin active resource|pinnedSnapshot|isInspectorPinned/);
  assert.match(appTopBarSource, /ariaLabel="Toggle Right Sidebar"/);
  assert.match(appTopBarSource, /tooltip=\{`Toggle Right Sidebar/);
  assert.doesNotMatch(appTopBarSource + rightSidebarSource + rightDockPanelsSource + dockPrimitivesSource, /Workbench Dock|Workspace Dock|Dock Error|Refresh dock/);
  assert.match(rightSidebarSource, /event\.key === 'Escape'[\s\S]*?closeInspector\(\)/);
});
test('global shell keeps run lifecycle in Supervision instead of duplicating Agent Activity', () => {
  assert.match(actionIconSource, /aria-pressed=\{ariaPressed\}/);
  assert.doesNotMatch(actionIconSource, /<Icon[^>]*\bactive=\{/);
  assert.ok(appTopBarSource.indexOf('icon={isSidebarCollapsed ? PanelLeft : PanelLeftClose}') < appTopBarSource.indexOf('icon={isInspectorOpen ? PanelRightOpenIcon : PanelRightClosedIcon}'));
  assert.match(downSidebarSource, /export const DownSidebarProvider/);
  assert.match(downSidebarSource, /export const useDownSidebar/);
  assert.match(downSidebarSource, /No run selected/);
  assert.match(downSidebarSource, /\{isOpen && \(/);
  assert.match(rootLayoutSource, /<DownSidebarProvider>/);
  assert.doesNotMatch(downSidebarSource + runInspectorSource, /CustomEvent/);
  assert.doesNotMatch(runInspectorSource, /addEventListener/);
  assert.doesNotMatch(rightSidebarSource, /Agent Activity/);
  assert.doesNotMatch(appWorkspaceShellSource, /custos-workspace[^\n]*select-none/);
  assert.match(downSidebarSource, /aria-label="Resize Run Logs"[\s\S]*?event\.key === 'ArrowUp'[\s\S]*?event\.key === 'ArrowDown'/);
  assert.match(downSidebarSource, /aria-label="Run Logs panel"/);
  assert.match(appTopBarSource, /ariaLabel=\{isDownSidebarOpen \? 'Close Run Logs' : 'Open Run Logs'\}/);
});
test('run logs have one canonical panel and stay scoped to one run', () => {
  assert.match(runInspectorSource, /selectRun\(\{ runId, sessionId, taskId, workspaceId: workspaceId \?\? detail\?\.run\.workspace_id \?\? undefined, status: detail\?\.run\.status \}\)/);
  assert.match(runInspectorSource, /openLogs\(\{ runId, sessionId, taskId, workspaceId: workspaceId \?\? detail\?\.run\.workspace_id \?\? undefined, status: detail\?\.run\.status \}\)/);
  assert.match(runInspectorSource, /getRunWaterfall\(runId, workspaceId, controller\.signal\)/);
  assert.doesNotMatch(runInspectorSource, /Correlated Logs|StructuredLogStream/);
  assert.match(downSidebarSource, /<StructuredLogStream key=\{scope\} logs=\{logs\} \/>/);
  assert.match(downSidebarSource, /params\.set\('runLogs', '1'\)/);
  assert.match(downSidebarSource, /params\.set\('logRunId', next\.runId\)/);
  assert.match(downSidebarSource, /params\.delete\(key\)/);
  assert.match(downSidebarSource, /deepLinkWasActive\.current/);
  assert.match(rootLayoutSource, /<DownSidebar \/>/);
  assert.match(downSidebarSource, /listSupervisionLogs\(\{ run_id: target\.runId, workspace_id: target\.workspaceId, limit: 300 \}, controller\.signal\)/);
  assert.match(downSidebarSource, /entry\.run_id === target\.runId/);
  assert.match(downSidebarSource, /subscribeGlobalEvents/);
  assert.match(downSidebarSource, /event\.type === 'run_updated' \|\| event\.type === 'lagged'/);
  assert.match(downSidebarSource, /addEventListener\('visibilitychange', onVisibilityChange\)/);
  assert.match(downSidebarSource, /setInterval\(\(\) => \{ if \(!document\.hidden\) void refresh\(\); \}, 30_000\)/);
  assert.match(downSidebarSource, /getRunWaterfall\(target\.runId, target\.workspaceId, controller\.signal\)/);
  assert.match(downSidebarSource, /updateStatus\(target\.runId, waterfall\.run\.status\)/);
  assert.match(downSidebarSource, /Open this run in Activity/);
  assert.match(downSidebarSource, /No log entries recorded for this run/);
  assert.match(downSidebarSource, /aria-label="Run Logs panel"/);
  assert.match(dashboardPageSource, /item\.run_id === runId && \(!sessionId \|\| item\.sessionId === sessionId\)/);
  assert.match(dashboardPageSource, /setBucket\(supervisionBucket\(run\.status\)\)/);
});
test('global event subscribers receive a refresh signal after offline startup and reconnect', async () => {
  const sources = [];
  const timers = new Map();
  let timerId = 0;
  class TestEventSource {
    constructor() { sources.push(this); }
    addEventListener() {}
    close() {}
  }
  const { subscribeGlobalDaemonEvents } = helpers('api/global_events.ts', [
    'listeners', 'activeSource', 'reconnectTimer', 'connecting', 'wasDisconnected',
    'ensureConnected', 'subscribeGlobalDaemonEvents',
  ], {
    EventSource: TestEventSource,
    window: {
      setTimeout: (callback) => { timers.set(++timerId, callback); return timerId; },
      clearTimeout: (id) => timers.delete(id),
    },
  });
  const drain = () => new Promise((resolve) => setImmediate(resolve));
  const reconnect = async () => {
    assert.equal(timers.size, 1);
    const [[id, callback]] = timers;
    timers.delete(id);
    callback();
    await drain();
    sources.at(-1).onopen();
  };
  let offline = true;
  const events = [];
  const unsubscribe = subscribeGlobalDaemonEvents(async () => {
    if (offline) throw new Error('Daemon unavailable');
    return 'http://localhost';
  }, (event) => events.push(event.type));
  await drain();
  assert.equal(sources.length, 0);
  offline = false;
  await reconnect();
  assert.deepEqual(events, ['lagged']);
  sources[0].onerror();
  await reconnect();
  assert.deepEqual(events, ['lagged', 'lagged']);
  unsubscribe();
  assert.equal(timers.size, 0);
});
test('right sidebar selects a valid lens tab during the first render after workbench switch', () => {
  assert.match(rightSidebarSource, /const renderedTabId = tabs\.some\(\(tab\) => tab\.id === activeTabId\) \? activeTabId : tabs\[0\]\.id/);
  assert.match(rightSidebarSource, /const selected = renderedTabId === tab\.id/);
  assert.match(rightSidebarSource, /tabId=\{renderedTabId\}/);
  assert.match(rightSidebarSource, /inspector-tab-\$\{renderedTabId\}/);
});
test('empty resource canvas describes each workbench and avoids a duplicate resource opener', () => {
  const wbRegSrc = fs.readFileSync(new URL('../../apps/desktop/ui/src/architecture/workbenchRegistry.ts', import.meta.url), 'utf8');
  for (const title of ['Coding workspace', 'Research workspace', 'Copilot workspace', 'Quant workspace']) {
    assert.ok(wbRegSrc.includes(`title: '${title}'`), `${title} empty state should be defined in WorkbenchRegistry`);
  }
  assert.match(orcaTabbedContainerSource, /workbenchRegistry\.resolve\(props\.mode\)\.emptyState/);
  assert.match(orcaTabbedContainerSource, /aria-label="Open resource in group"/);
  assert.match(orcaTabbedContainerSource, /action=\{props\.onNewConversation &&/);
  assert.doesNotMatch(orcaTabbedContainerSource, /Plus size=\{13\} \/>Open resource/);
});
test('right sidebar session and task follow the selected canvas resource scope', () => {
  assert.match(appWorkspaceShellSource, /const inspectedSession = isWebTabOpen[\s\S]*?inspectedTab && \['conversation', 'chat'\]\.includes\(inspectedTab\.type \|\| inspectedTab\.id\) \? activeSession : undefined/);
  assert.match(appWorkspaceShellSource, /const inspectedTask = isWebTabOpen[\s\S]*?inspectedTab && \['tasks', 'task'\]\.includes\(inspectedTab\.type \|\| inspectedTab\.id\)/);
  assert.match(appWorkspaceShellSource, /: undefined\s*:\s*activeSession;/);
});
test('right sidebar does not render results or action errors from a previous resource scope', () => {
  assert.match(rightDockPanelsSource, /currentScopeKey\.current = scopeKey/);
  assert.match(rightDockPanelsSource, /currentScopeKey\.current === requestScopeKey/);
  assert.match(rightDockPanelsSource, /loadedScopeKey === scopeKey/);
  assert.match(rightDockPanelsSource, /diffFiles=\{dataIsCurrent \? diffFiles : \[\]\}/);
  assert.match(rightDockPanelsSource, /outbox=\{dataIsCurrent \? outbox : \[\]\}/);
  assert.match(rightDockPanelsSource, /currentScopeKey\.current === actionScopeKey/);
  assert.match(rightDockPanelsSource, /Research Sources and Claims are unavailable because the Research workbench is not installed or enabled for this profile\./);
  assert.match(rightDockPanelsSource, /error\.startsWith\('pack_disabled:'\)/);
});
test('right sidebar resets file navigation as part of workspace scope selection', () => {
  assert.match(rightDockPanelsSource, /const relativeDir = directorySelection\.workspaceId === workspaceId \? directorySelection\.path : ''/);
  assert.match(rightDockPanelsSource, /const currentPath = previous\.workspaceId === workspaceId \? previous\.path : ''/);
  assert.doesNotMatch(rightDockPanelsSource, /setRelativeDir\(''\);\s*\}, \[activeWorkspace\?\.id\]\)/);
});
test('opening a specific file keeps its path when the initial workspace list resolves', () => {
  const filesChangesDataSource = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/workbenches/coding/FilesChangesPane/useFilesChangesData.ts', import.meta.url), 'utf8');
  const initialWorkspaceEffect = filesChangesDataSource.match(/useEffect\(\(\) => \{\s*if \(initialWorkspaceId && appliedInitialWorkspace\.current !== initialWorkspaceId && workspaces\.some\(\(w(?:orkspace)?\) => (?:w|workspace)\.id === initialWorkspaceId\)\) \{[\s\S]*?\n  \}, \[initialWorkspaceId, workspaces\]\);/);
  assert.ok(initialWorkspaceEffect, 'initial workspace synchronization effect must stay scoped and testable');
  assert.match(initialWorkspaceEffect[0], /selectedWorkspaceIdRef\.current !== initialWorkspaceId/);
  assert.match(initialWorkspaceEffect[0], /setSelectedPath\(null\)/);
  assert.match(filesChangesDataSource, /useState<string \| null>\(initialFilePath \|\| null\)/);
  assert.match(filesChangesDataSource, /if \(initialFilePath && initialFilePath !== selectedPath\) \{\s*setSelectedPath\(initialFilePath\);/);
});
test('right sidebar Coding panels distinguish pending reads from genuinely empty workspaces', () => {
  assert.match(rightDockPanelsSource, /hasCurrentData=\{dataIsCurrent\}/);
  assert.match(codingDockPanelSource, /Loading Git changes…/);
  assert.match(codingDockPanelSource, /Working tree clean\./);
  assert.match(codingDockPanelSource, /Loading workspace files…/);
  assert.match(codingDockPanelSource, /This folder is empty\./);
  assert.match(codingDockPanelSource, /Loading verification checks…/);
});
test('hidden conversation tabs keep their draft but pause live-run listeners', () => {
  assert.match(liveRunSource, /useLiveRunSnapshot\(runId: string \| undefined, enabled = true\)/);
  assert.match(liveRunSource, /setSnapshot\(scopedLiveRunStore\.get\(runId\)\);\s*if \(!enabled\) return;\s*const unsubscribe = scopedLiveRunStore\.subscribe/);
  assert.match(conversationPaneSource, /useLiveRunSnapshot\(liveMessage\?\.runId, isResourceActive\)/);
  assert.match(resourceContentSource, /isResourceActive=\{isResourceActive\}/);
});
test('quota rows summarize provider errors and disclose raw diagnostics on demand', () => {
  const helper = quotaStatusSource.match(/export const summarizeQuotaStatus =[\s\S]*?\n};/);
  assert.ok(helper, 'quota status mapping must stay pure and independently testable');
  const compiled = ts.transpileModule(`${helper[0]}\nexports.summarizeQuotaStatus = summarizeQuotaStatus;`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const quotaExports = {};
  vm.runInNewContext(compiled, { exports: quotaExports });
  assert.equal(quotaExports.summarizeQuotaStatus('unavailable', 'No stored provider credential is available.'), 'Reconnect this account to refresh quota.');
  assert.equal(quotaExports.summarizeQuotaStatus('unavailable', 'Validation failed: Quota service unavailable'), 'Quota service is unavailable.');
  assert.equal(quotaExports.summarizeQuotaStatus('unsupported'), 'This provider does not report quota windows.');
  assert.match(quotaStatusSource, /<summary className="w-fit cursor-pointer hover:text-fg-muted">Diagnostic details<\/summary>/);
  assert.match(usagePopoverSource, /<QuotaDiagnostics quota=\{quota\} \/>/);
  assert.doesNotMatch(usagePopoverSource, /\{\(quota\.message \|\| quota\.error\) && <p/);
});
test('status popovers close on Escape and restore focus to their trigger', () => {
  for (const source of [usagePopoverSource, resourceUsagePopoverSource]) {
    assert.match(source, /event\.key !== 'Escape'/);
    assert.match(source, /window\.addEventListener\('keydown', onKeyDown, true\)/);
    assert.match(source, /requestAnimationFrame\(\(\) => restoreFocus\?\.\(\)\)/);
  }
  assert.match(appStatusBarSource, /aria-label="Application Status Bar"/);
  assert.match(appStatusBarSource, /aria-haspopup="dialog"/);
  assert.match(appStatusBarSource, /aria-expanded=\{isUsageOpen\}/);
  assert.match(appStatusBarSource, /restoreFocus=\{\(\) => usageTriggerRef\.current\?\.focus\(\)\}/);
  assert.match(appStatusBarSource, /ResourceUsagePopover/);
});
function invariant(state, expected) {
  const groups = canvasGroups(state.root);
  const tabs = groups.flatMap(group => group.tabIds);
  assert.equal(new Set(tabs).size, tabs.length, 'each tab has exactly one owner');
  assert.deepEqual([...tabs].sort(), [...expected].sort());
  for (const group of groups) assert.ok(group.tabIds.length ? group.tabIds.includes(group.activeTabId) : group.activeTabId === '');
  assert.ok(groups.some(group => group.id === state.focusedGroupId));
}
test('three nested groups, moving, closing and merging preserve resource ownership', () => {
  let state = createCanvas(['a', 'b', 'c'], 'a');
  const original = JSON.stringify(state);
  state = reduce(state, { type: 'split', groupId: 'root', newGroupId: 'right', axis: 'horizontal', tabId: 'b' });
  state = reduce(state, { type: 'split', groupId: 'right', newGroupId: 'bottom', axis: 'vertical', tabId: 'c' });
  invariant(state, ['a', 'b', 'c']);
  assert.equal(canvasGroups(state.root).length, 3);
  state = reduce(state, { type: 'move', groupId: 'bottom', tabId: 'a', beforeTabId: 'c' });
  assert.deepEqual(plain(canvasGroups(state.root).find(group => group.id === 'bottom').tabIds), ['a', 'c']);
  invariant(state, ['a', 'b', 'c']);
  state = reduce(state, { type: 'close', tabId: 'a' });
  invariant(state, ['b', 'c']);
  state = reduce(state, { type: 'merge' });
  invariant(state, ['b', 'c']);
  assert.equal(canvasGroups(state.root).length, 1);
  assert.equal(original, JSON.stringify(createCanvas(['a', 'b', 'c'], 'a')), 'input remains immutable');
});
test('empty groups accept new resources and final close is recoverable', () => {
  let state = reduce(createCanvas(['a']), { type: 'split', groupId: 'root', newGroupId: 'empty', axis: 'horizontal' });
  state = reconcileCanvas(state, ['a', 'b'], 'b');
  assert.equal(canvasGroups(state.root).find(group => group.id === 'empty').activeTabId, 'b');
  state = reduce(reduce(state, { type: 'close', tabId: 'a' }), { type: 'close', tabId: 'b' });
  invariant(state, []);
  invariant(reconcileCanvas(state, ['new']), ['new']);
});
test('restore rejects malformed, excessive and duplicate-node trees; stale refs are removed', () => {
  for (const bad of [null, {}, { version: 1, root: { kind: 'group', id: 'x', tabIds: 'wrong' } }, { version: 2 }]) {
    invariant(restoreCanvas(bad, ['a']), ['a']);
  }
  const state = reduce(createCanvas(['a', 'stale']), { type: 'split', groupId: 'root', newGroupId: 'right', axis: 'horizontal', tabId: 'stale' });
  const restored = restoreCanvas(JSON.parse(JSON.stringify(state)), ['a', 'new'], 'new');
  invariant(restored, ['a', 'new']);
  const duplicate = plain(state); duplicate.root.second.id = 'root';
  assert.equal(restoreCanvas(duplicate, ['a']).root.kind, 'group');
  const brokenRatio = plain(state); brokenRatio.root.ratio = 900;
  assert.equal(restoreCanvas(brokenRatio, ['a']).root.ratio, 80);
});
test('resize bounds, focus, zoom and invalid moves never change tab identities', () => {
  let state = reduce(createCanvas(['a', 'b']), { type: 'split', groupId: 'root', newGroupId: 'right', axis: 'vertical', tabId: 'b' });
  state = reduce(state, { type: 'resize', splitId: 'split:right', ratio: -20 }); assert.equal(state.root.ratio, 20);
  state = reduce(state, { type: 'resize', splitId: 'split:right', ratio: NaN }); assert.equal(state.root.ratio, 50);
  state = reduce(state, { type: 'zoom', groupId: 'right' }); assert.equal(state.zoomedGroupId, 'right');
  state = reduce(state, { type: 'zoom', groupId: 'right' }); assert.equal(state.zoomedGroupId, null);
  assert.equal(reduce(state, { type: 'move', groupId: 'missing', tabId: 'a' }), state);
  invariant(state, ['a', 'b']);
});
test('layout round-trip preserves nested axis, ratio, selected tab and zoom without execution data', () => {
  let state = reduce(createCanvas(['a', 'b']), { type: 'split', groupId: 'root', newGroupId: 'right', axis: 'vertical', tabId: 'b' });
  state = reduce(state, { type: 'resize', splitId: 'split:right', ratio: 63 });
  state = reduce(state, { type: 'zoom', groupId: 'right' });
  assert.deepEqual(plain(restoreCanvas(plain(state), ['a', 'b'])), plain(state));
});
test('long mixed action sequence keeps every resource in exactly one group', () => {
  let state = createCanvas(['a', 'b', 'c', 'd']);
  for (let index = 0; index < 80; index++) {
    const groups = canvasGroups(state.root);
    const group = groups[index % groups.length];
    if (index % 9 === 0 && groups.length < 5) state = reduce(state, { type: 'split', groupId: group.id, newGroupId: `g${index}`, axis: index % 2 ? 'vertical' : 'horizontal' });
    else state = reduce(state, { type: 'move', groupId: group.id, tabId: ['a', 'b', 'c', 'd'][index % 4] });
    state = restoreCanvas(plain(state), ['a', 'b', 'c', 'd']);
    invariant(state, ['a', 'b', 'c', 'd']);
  }
});

test('closing a group transfers resources and collapses the tree without closing a resource', () => {
  let state = reduce(createCanvas(['a', 'b']), { type: 'split', groupId: 'root', newGroupId: 'right', axis: 'vertical', tabId: 'b' });
  state = reduce(state, { type: 'removeGroup', groupId: 'right' });
  invariant(state, ['a', 'b']);
  assert.equal(state.root.kind, 'group');
  assert.equal(reduce(state, { type: 'removeGroup', groupId: 'root' }), state);
});
test('changing focused resources while zoomed shows the destination group', () => {
  let state = reduce(createCanvas(['a', 'b']), { type: 'split', groupId: 'root', newGroupId: 'right', axis: 'horizontal', tabId: 'b' });
  state = reduce(state, { type: 'zoom', groupId: 'right' });
  state = reduce(state, { type: 'focus', groupId: 'root', tabId: 'a' });
  assert.equal(state.zoomedGroupId, 'root');
  state = reconcileCanvas(state, ['a', 'b'], 'b');
  assert.equal(state.zoomedGroupId, 'right');
});

function resolveSrcPath(path) {
  if (fs.existsSync(new URL(`../../apps/desktop/ui/src/${path}`, import.meta.url))) {
    return path;
  }
  if (path.includes('components/workbenches/copilot/')) {
    const candidate = path.replace('components/workbenches/copilot/', 'components/workbenches/assistant/');
    if (fs.existsSync(new URL(`../../apps/desktop/ui/src/${candidate}`, import.meta.url))) return candidate;
  }
  if (path.includes('components/workbenches/engineering/')) {
    const candidate = path.replace('components/workbenches/engineering/', 'components/workbenches/coding/');
    if (fs.existsSync(new URL(`../../apps/desktop/ui/src/${candidate}`, import.meta.url))) return candidate;
  }
  if (path.includes('features/')) {
    const candidate = path.replace('features/', 'components/modals/');
    if (fs.existsSync(new URL(`../../apps/desktop/ui/src/${candidate}`, import.meta.url))) return candidate;
  }
  return path;
}

// Isolate pure presentation/wire helpers with the repository's existing compiler.
function helpers(path, names, globals = {}) {
  path = resolveSrcPath(path);
  let source = fs.readFileSync(new URL(`../../apps/desktop/ui/src/${path}`, import.meta.url), 'utf8');
  if (source.includes("from './normalizers'")) {
    const normSource = fs.readFileSync(new URL('../../apps/desktop/ui/src/api/normalizers.ts', import.meta.url), 'utf8');
    source = normSource + '\n' + source;
  }
  if (source.includes("from './transport'")) {
    const transSource = fs.readFileSync(new URL('../../apps/desktop/ui/src/api/transport.ts', import.meta.url), 'utf8');
    source = transSource + '\n' + source;
  }
  for (const contrib of ['coding', 'research', 'assistant', 'quant']) {
    if (source.includes(`'./${contrib}/contribution'`)) {
      const contribSource = fs.readFileSync(new URL(`../../apps/desktop/ui/src/components/workbenches/${contrib}/contribution.ts`, import.meta.url), 'utf8');
      source = contribSource + '\n' + source;
    }
  }
  const parsed = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const selected = parsed.statements.filter(statement => {
    if (ts.isClassDeclaration(statement)) return names.includes(statement.name?.text) || true;
    if (ts.isFunctionDeclaration(statement)) return names.includes(statement.name?.text);
    if (ts.isVariableStatement(statement)) return statement.declarationList.declarations.some(declaration => names.includes(declaration.name.getText(parsed)));
    return false;
  });
  const output = ts.transpileModule(ts.createPrinter().printFile(ts.factory.updateSourceFile(parsed, selected)), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const result = {};
  vm.runInNewContext(output, { exports: result, atob, Uint8Array, Date, ...globals });
  return result;
}
test('annotation wire format preserves exact version, target and RFC3339 timestamp', () => {
  const api = helpers('api/daemon_client.ts', ['camelKey', 'snakeKey', 'mapKeysDeep', 'fromDaemon', 'toDaemon', 'annotationFromWire', 'annotationToWire']);
  const annotation = {
    id: 'a', artifactPath: 'figure.png', artifactVersion: 2,
    target: { type: 'image_pin', xRatio: .2, yRatio: .7, pinNumber: 1 },
    note: 'Check error bars', actor: 'researcher', status: 'pending', createdAt: 1700000000123
  };
  const wire = api.annotationToWire(annotation);
  assert.equal(wire.created_at, '2023-11-14T22:13:20.123Z');
  assert.equal(wire.target.x_ratio, .2);
  assert.deepEqual(plain(api.annotationFromWire(wire)), annotation);
  assert.throws(() => api.annotationToWire({ ...annotation, createdAt: NaN }));
});

test('workspace diff adapter restores snake-case contract after daemon normalization', () => {
  const { fromDaemon } = helpers('api/daemon_client.ts', ['camelKey', 'mapKeysDeep', 'fromDaemon']);
  const normalizeEntry = namedHandler('api/workbenches/coding_client.ts', 'normalizeWorkspaceDiffEntry', { fromDaemon });
  const normalizeSummary = namedHandler('api/workbenches/coding_client.ts', 'normalizeWorkspaceDiffSummary', { fromDaemon, normalizeWorkspaceDiffEntry: normalizeEntry });
  const normalizeFileDiff = namedHandler('api/workbenches/coding_client.ts', 'normalizeWorkspaceFileDiff', { fromDaemon });
  const summary = normalizeSummary({
    workspace_id: 'ws-1', head_hash: 'head', base_hash: 'base', branch: 'feature',
    files: [{ path: 'src/main.rs', old_path: 'src/old.rs', status: 'R', is_staged: true, additions: 3, deletions: 2 }],
    raw_diff: 'patch', total_additions: 3, total_deletions: 2, is_clean: false,
  });
  assert.equal(summary.workspace_id, 'ws-1');
  assert.equal(summary.total_additions, 3);
  assert.equal(summary.total_deletions, 2);
  assert.equal(summary.files[0].old_path, 'src/old.rs');
  assert.equal(summary.files[0].is_staged, true);
  const fileDiff = normalizeFileDiff({ workspace_id: 'ws-1', path: 'src/main.rs', diff: 'patch', is_staged: true });
  assert.equal(fileDiff.workspace_id, 'ws-1');
  assert.equal(fileDiff.is_staged, true);
});
test('editing notebook source invalidates old output; unchanged source retains it', () => {
  const { editNotebookCell } = helpers('components/workbenches/research/NotebookWorkbenchPane.tsx', ['editNotebookCell']);
  const cell = { id: 'a', source: 'print(42)', status: 'success', execution_count: 1, stdout: '42', output_image: 'old', wall_ms: 10 };
  assert.equal(editNotebookCell(cell, cell.source), cell);
  const changed = editNotebookCell(cell, 'print(43)');
  assert.equal(changed.status, 'idle'); assert.equal(changed.stdout, null); assert.equal(changed.execution_count, null); assert.equal(changed.output_image, null);
  assert.equal(cell.stdout, '42');
});
test('PDF decoding preserves binary bytes and refuses text or malformed transport', () => {
  const { decodePdfBytes } = helpers('components/viewer/PdfViewer.tsx', ['decodePdfBytes']);
  const bytes = Buffer.from('%PDF-1.7\n\xff\xfe\x00', 'latin1');
  assert.deepEqual(Buffer.from(decodePdfBytes(bytes.toString('base64'))), bytes);
  assert.deepEqual(Buffer.from(decodePdfBytes(`data:application/pdf;base64,${bytes.toString('base64')}`)), bytes);
  for (const invalid of ['%PDF-1.7 text', 'not base64!!!', Buffer.from('not PDF').toString('base64')]) assert.throws(() => decodePdfBytes(invalid));
});

test('workspace file normalization retains binary metadata used by shared viewers', () => {
  const { normalizeWorkspaceFile } = helpers('api/daemon_client.ts', ['normalizeWorkspaceFile']);
  for (const wire of [{ workspace_id: 'w', is_binary: true, size_bytes: 42, line_count: 0 }, { workspaceId: 'w', isBinary: true, sizeBytes: 42, lineCount: 0 }]) {
    const file = normalizeWorkspaceFile({ ...wire, path: 'figure.png', content: 'bytes', truncated: false });
    assert.equal(file.workspace_id, 'w'); assert.equal(file.is_binary, true); assert.equal(file.size_bytes, 42);
  }
});

test('resource opening reuses only the exact workspace, session, Task and agent scope', () => {
  const { findScopedResourceTab } = helpers('components/workbenches/workbenchResources.tsx', ['getTabType', 'findScopedResourceTab'], {
    DEFAULT_RESOURCES: [{ id: 'files' }, { id: 'agents' }],
  });
  const tab = { id: 'files-a', type: 'files', title: 'Files', workspaceId: 'w1', sessionId: 's1', taskId: 't1' };
  const scope = { workspaceId: 'w1', sessionId: 's1', taskId: 't1' };
  assert.equal(findScopedResourceTab([tab], 'files', scope), tab);
  for (const field of ['workspaceId', 'sessionId', 'taskId', 'agentId']) {
    assert.equal(findScopedResourceTab([tab], 'files', { ...scope, [field]: 'other' }), undefined, field);
  }
  assert.equal(findScopedResourceTab([tab], 'agents', scope), undefined);
  assert.equal(findScopedResourceTab([{ ...tab, id: 'files-forged', type: 'unsupported' }], 'files', scope), undefined);
});

test('synthesis navigation accepts only a bounded claim locator in its resource URL', () => {
  const { synthesisClaimFromUrl } = helpers('components/workbenches/workbenchResources.tsx', ['synthesisClaimFromUrl'], { URL });
  assert.equal(synthesisClaimFromUrl('custos://synthesis?claim=claim-42'), 'claim-42');
  for (const value of ['invalid', 'https://synthesis?claim=a', 'custos://other?claim=a', 'custos://synthesis', 'custos://synthesis?claim=%00', `custos://synthesis?claim=${'a'.repeat(129)}`]) {
    assert.equal(synthesisClaimFromUrl(value), undefined);
  }
});

test('switching a notebook cell to Markdown invalidates executed Python output', () => {
  const { editNotebookCell } = helpers('components/workbenches/research/NotebookWorkbenchPane.tsx', ['editNotebookCell']);
  const cell = { id: 'a', cell_type: 'code', source: 'print(42)', status: 'success', execution_count: 1, stdout: '42', output_image: 'old', wall_ms: 1 };
  const markdown = editNotebookCell(cell, cell.source, 'markdown');
  assert.equal(markdown.cell_type, 'markdown');
  assert.equal(markdown.stdout, null); assert.equal(markdown.execution_count, null); assert.equal(markdown.status, 'idle');
  assert.equal(editNotebookCell(markdown, markdown.source, 'markdown'), markdown);
  assert.equal(cell.stdout, '42');
});

test('desk arrangement preserves every open resource, exact ownership and restoration', () => {
  const original = createCanvas(['files', 'agent', 'terminal', 'notes']);
  const arranged = reduce(original, { type: 'arrange', tabIds: ['files', 'agent', 'terminal'], layout: 'review' });
  invariant(arranged, ['files', 'agent', 'terminal', 'notes']);
  assert.equal(arranged.root.first.activeTabId, 'files');
  assert.equal(arranged.root.second.axis, 'vertical');
  assert.deepEqual(plain(canvasGroups(arranged.root)[0].tabIds), ['files', 'notes']);
  const repeated = reduce(arranged, { type: 'arrange', tabIds: ['files', 'agent', 'terminal'], layout: 'review' });
  assert.deepEqual(plain(repeated), plain(arranged));
  invariant(restoreCanvas(plain(arranged), ['files', 'agent', 'terminal', 'notes']), ['files', 'agent', 'terminal', 'notes']);
  assert.equal(canvasGroups(original.root).length, 1);
});
test('desk arrangement rejects unknown or duplicate resources without losing tabs', () => {
  const state = createCanvas(['a', 'b', 'c']);
  assert.equal(reduce(state, { type: 'arrange', tabIds: ['a', 'a', 'missing'], layout: 'columns' }), state);
  const arranged = reduce(state, { type: 'arrange', tabIds: ['c', 'b', 'c', 'missing'], layout: 'columns' });
  invariant(arranged, ['a', 'b', 'c']);
  assert.equal(canvasGroups(arranged.root).length, 2);
});
test('picker and desk use one resource membership registry per workbench', () => {
  const { workbenchResourceIds } = helpers('components/workbenches/workbenchResources.tsx', ['workbenchResourceIds']);
  for (const [mode, expected] of [
    ['engineering', ['files', 'agents', 'terminal', 'browser', 'emulator']],
    ['research', ['literature', 'lab', 'artifacts', 'findings']],
    ['copilot', ['tasks', 'drafts', 'notes', 'automations']],
    ['quant', ['alpha', 'tearsheet', 'risk_audit', 'execution', 'terminal', 'files']],
  ]) {
    const ids = workbenchResourceIds(mode);
    assert.equal(ids.length, new Set(ids).size);
    for (const id of [...expected, 'conversation']) assert.ok(ids.includes(id), `${mode} should include ${id}`);
    assert.ok(!ids.includes('bots'), `${mode} must not expose legacy Studio bots tab`);
  }
  assert.ok(!workbenchResourceIds('engineering').includes('tasks'), 'Coding screen must not mix Tasks tab');
  assert.ok(!workbenchResourceIds('research').includes('tasks'), 'Research screen must not mix Tasks tab');
  assert.ok(!workbenchResourceIds('quant').includes('tasks'), 'Quant screen must not mix Tasks tab');
  assert.deepEqual(plain(workbenchResourceIds('code')), plain(workbenchResourceIds('engineering')));
  assert.ok(!workbenchResourceIds('copilot').includes('lab'));
  assert.ok(!workbenchResourceIds('copilot').includes('emulator'));
  assert.ok(!workbenchResourceIds('copilot').includes('browser'));
  assert.ok(!workbenchResourceIds('quant').includes('emulator'));
  assert.ok(!workbenchResourceIds('quant').includes('browser'));
  assert.ok(!workbenchResourceIds('research').includes('emulator'));
  assert.ok(!workbenchResourceIds('engineering').includes('activity'));
  assert.ok(!workbenchResourceIds('engineering').includes('worktrees'));
  assert.deepEqual(plain(workbenchResourceIds('copilot', false)), ['drafts', 'outbox', 'automations']);
  assert.ok(!workbenchResourceIds('research', false).includes('conversation'));
});

test('composer drafts stay with their session across navigation and shared renderers', () => {
  const window = new EventTarget();
  let notifications = 0;
  window.addEventListener('custos:composer-updated', () => notifications++);
  const api = helpers('components/chat/conversationDrafts.ts', ['conversationDrafts', 'readConversationDraft', 'writeConversationDraft', 'appendConversationDraft'], { window, Event });
  api.writeConversationDraft('s1', 'Unsent question');
  api.writeConversationDraft('s2', 'Other conversation');
  api.appendConversationDraft('s1', 'Selected figure context');
  assert.equal(api.readConversationDraft('s1'), 'Unsent question\n\nSelected figure context');
  assert.equal(api.readConversationDraft('s2'), 'Other conversation');
  api.writeConversationDraft('s1', '');
  assert.equal(api.readConversationDraft('s1'), '');
  assert.equal(api.readConversationDraft('s2'), 'Other conversation');
  const before = notifications;
  api.appendConversationDraft('', 'must not leak');
  assert.equal(notifications, before);
  assert.equal(api.readConversationDraft(''), '');
});

test('send acknowledgement clears only the accepted, unchanged Session draft', () => {
  const window = new EventTarget();
  const api = helpers('components/chat/conversationDrafts.ts', ['conversationDrafts', 'readConversationDraft', 'writeConversationDraft', 'clearAcceptedConversationDraft'], { window, Event });
  api.writeConversationDraft('s1', 'Original');
  api.writeConversationDraft('s2', 'Other');
  assert.equal(api.clearAcceptedConversationDraft('s1', 'Original', false), false);
  assert.equal(api.readConversationDraft('s1'), 'Original');
  api.writeConversationDraft('s1', 'Edited while pending');
  assert.equal(api.clearAcceptedConversationDraft('s1', 'Original', true), false);
  assert.equal(api.readConversationDraft('s1'), 'Edited while pending');
  assert.equal(api.clearAcceptedConversationDraft('s1', 'Edited while pending', true), true);
  assert.equal(api.readConversationDraft('s1'), '');
  assert.equal(api.readConversationDraft('s2'), 'Other');
});

test('automations schedule validator accepts valid triggers and refuses invalid cron or webhook slugs', () => {
  const { validateAutomationSchedule } = helpers('components/workbenches/assistant/AutomationsPane.tsx', ['validateAutomationSchedule']);
  assert.equal(validateAutomationSchedule('manual', ''), 'manual');
  assert.equal(validateAutomationSchedule('cron', '0 9 * * 1-5'), '0 9 * * 1-5');
  assert.equal(validateAutomationSchedule('cron', '*/15 * * * *'), '*/15 * * * *');
  assert.equal(validateAutomationSchedule('webhook', 'daily-brief'), 'daily-brief');
  for (const bad of ['', '0 9 *', '* *', 'a b c d']) assert.equal(validateAutomationSchedule('cron', bad), null);
  for (const badHook of ['', 'bad path!', 'http://evil']) assert.equal(validateAutomationSchedule('webhook', badHook), null);
});

const supervision = helpers('app/dashboard/page.tsx', ['supervisionBucket', 'loadSupervisionRuns']);
test('supervision keeps completed runs distinct from acceptance and unknown states in history', () => {
  assert.equal(supervision.supervisionBucket('completed'), 'review');
  assert.equal(supervision.supervisionBucket('suspended'), 'attention');
  assert.equal(supervision.supervisionBucket('active'), 'running');
  for (const status of ['failed', 'cancelled', 'unknown', 'disconnected']) assert.equal(supervision.supervisionBucket(status), 'history');
});
test('supervision bounds concurrency, deduplicates sessions, and reports missing coverage without fabricated runs', async () => {
  let active = 0, peak = 0;
  const calls = [];
  const result = await supervision.loadSupervisionRuns(['a', 'a', 'b', 'bad', 'c', 'd', 'e'], async id => {
    calls.push(id); active++; peak = Math.max(peak, active);
    await new Promise(resolve => setTimeout(resolve, 2));
    active--;
    if (id === 'bad') throw new Error('unavailable');
    return id === 'b' ? [] : [{ run_id: `run-${id}`, status: 'active' }];
  });
  assert.equal(calls.filter(id => id === 'a').length, 1);
  assert.ok(peak <= 4);
  assert.deepEqual(plain(result.failures), ['bad']);
  assert.equal(result.rows.length, 4);
  assert.ok(result.rows.every(row => row.sessionId !== 'bad' && row.sessionId !== 'b'));
  assert.deepEqual(plain(await supervision.loadSupervisionRuns([], () => { throw new Error('must not query'); })), { rows: [], failures: [] });
});

test('GitHub login output preserves device code and strips terminal escape sequences', () => {
  const { githubTerminalText } = helpers('features/providers/GitHubAuthModal.tsx', ['githubTerminalText']);
  assert.equal(githubTerminalText('\x1b[32mCode: ABCD-1234\x1b[0m\r\nPress Enter'), 'Code: ABCD-1234\nPress Enter');
  assert.equal(githubTerminalText('\x1b]0;title\x07Device page'), 'Device page');
});

// Execute the actual nested event handlers, without mounting editors or starting runtimes.
function nestedHandler(path, predicate, globals) {
  path = resolveSrcPath(path);
  const source = fs.readFileSync(new URL(`../../apps/desktop/ui/src/${path}`, import.meta.url), 'utf8');
  const parsed = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let expression;
  function visit(node) {
    if (!expression && predicate(node)) expression = ts.isVariableDeclaration(node) ? node.initializer : node.initializer.expression;
    ts.forEachChild(node, visit);
  }
  visit(parsed);
  assert.ok(expression, `Expected handler in ${path}`);
  const output = ts.transpileModule(`const handler = ${expression.getText(parsed)}; exports.handler = handler;`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(output, { exports, ...globals });
  return exports.handler;
}

test('focusing a peer Lab tab does not reopen its already-selected conversation or Task', () => {
  const calls = [];
  const props = {
    session: { id: 's' }, selectedTaskId: 't',
    onOpenSession: id => calls.push(['session', id]), onSelectTask: id => calls.push(['task', id])
  };
  const resourceTabs = { tabs: [{ id: 'lab', sessionId: 's', taskId: 't' }], setActiveTabId: id => calls.push(['tab', id]) };
  const focus = nestedHandler('components/workbenches/OrcaTabbedContainer.tsx', node => ts.isVariableDeclaration(node) && node.name.getText() === 'focus', {
    props, resourceTabs, dispatch: action => calls.push(['canvas', action.tabId]),
  });
  focus({ id: 'root' }, 'lab');
  assert.deepEqual(calls, [['canvas', 'lab'], ['tab', 'lab']]);
  calls.length = 0;
  props.session = { id: 'other' }; props.selectedTaskId = 'other-task';
  focus({ id: 'root' }, 'lab');
  assert.deepEqual(calls, [['canvas', 'lab'], ['tab', 'lab'], ['session', 's'], ['task', 't']]);
});

test('Research notebook, runs and training canonicalize cleanly into Lab without separate tab bloat', () => {
  const { workbenchResourceIds, canonicalTabType } = helpers('components/workbenches/workbenchResources.tsx', ['workbenchResourceIds', 'canonicalTabType']);
  const resources = workbenchResourceIds('research');
  for (const id of ['lab', 'literature', 'findings', 'terminal', 'files']) assert.ok(resources.includes(id));
  for (const legacy of ['notebook', 'runs', 'training', 'knowledge', 'experiments']) {
    assert.ok(!resources.includes(legacy), `${legacy} should not be a separate top-level tab`);
    assert.equal(canonicalTabType(legacy), 'lab');
  }
  assert.equal(canonicalTabType('claims'), 'findings');
});

test('terminal wire normalization retains workspace identity through camelCase transport', () => {
  const { normalizeTerminalSession } = helpers('api/daemon_client.ts', ['normalizeTerminalSession']);
  const normalized = normalizeTerminalSession({ id: 'term-1', workspaceId: 'worktree-a', workingDir: '/repo/a', createdAt: 123, closedAt: null });
  assert.equal(normalized.workspace_id, 'worktree-a');
  assert.equal(normalized.working_dir, '/repo/a');
  assert.equal(normalized.created_at, 123);
  assert.equal(normalized.closed_at, null);
});

test('terminal attachment requires an exact workspace and tab binding never aliases another command', () => {
  const { terminalBindingKey, terminalMatchesWorkspace } = helpers('hooks/useTerminalSession.ts', ['terminalBindingKey', 'terminalMatchesWorkspace']);
  assert.notEqual(terminalBindingKey('a', 'workspace', 'claude'), terminalBindingKey('b', 'workspace', 'claude'));
  assert.notEqual(terminalBindingKey('a', 'workspace', 'claude'), terminalBindingKey('a', 'other', 'claude'));
  assert.notEqual(terminalBindingKey('a', 'workspace', 'claude'), terminalBindingKey('a', 'workspace', 'codex'));
  assert.equal(terminalMatchesWorkspace({ workspace_id: 'a' }, 'a'), true);
  assert.equal(terminalMatchesWorkspace({ workspace_id: 'a' }, 'b'), false);
  assert.equal(terminalMatchesWorkspace({ workspace_id: '' }, ''), false);
});

test('harness wire normalization retains availability, cancellation and assurance', () => {
  const { normalizeHarness } = helpers('api/daemon_client.ts', ['normalizeHarness']);
  const normalized = normalizeHarness({
    id: 'agent', binaryPath: '/bin/agent', isAvailable: true, launchCmd: 'agent', profile: {
      toolMediation: 'provider_governed', worktreeOwnership: 'shared_live', supportsCancel: true, supportsSteer: false, costVisibility: 'none',
    }
  });
  assert.equal(normalized.binary_path, '/bin/agent');
  assert.equal(normalized.is_available, true);
  assert.equal(normalized.profile.supports_cancel, true);
  assert.equal(normalized.profile.tool_mediation, 'provider_governed');
});

test('Outbox never dispatches a pending, uncertain or already-dispatched action', () => {
  const { outboxActions } = helpers('components/workbenches/assistant/OutboxPane.tsx', ['outboxActions']);
  const operations = ['outbox.approve', 'outbox.reject', 'outbox.dispatch'];
  assert.equal(outboxActions('pending_approval', operations).approve, true);
  assert.equal(outboxActions('pending_approval', operations).reject, true);
  assert.equal(outboxActions('pending_approval', operations).dispatch, false);
  assert.equal(outboxActions('approved', operations).dispatch, true);
  assert.equal(outboxActions('approved', []).dispatch, false);
  for (const status of ['uncertain', 'failed', 'dispatching', 'receipted', 'succeeded']) {
    assert.deepEqual(plain(outboxActions(status, operations)), { approve: false, reject: false, dispatch: false });
  }
});

test('Training search shortcut stays pane-local and does not capture typing or IME', () => {
  let focused = 0, prevented = 0;
  const handler = nestedHandler('components/workbenches/research/TrainingRunsPane.tsx', node => ts.isJsxAttribute(node) && node.name.getText() === 'onKeyDown', {
    searchRef: { current: { focus: () => { focused++; } } },
  });
  const event = editable => ({ key: '/', nativeEvent: { isComposing: false }, target: { closest: () => editable }, preventDefault: () => { prevented++; } });
  handler(event(false));
  handler(event(true));
  handler({ ...event(false), metaKey: true });
  handler({ ...event(false), nativeEvent: { isComposing: true } });
  assert.equal(focused, 1); assert.equal(prevented, 1);
});

test('createCanvasFromPreset creates split canvas matching preset splitConfig', () => {
  const horizontal = createCanvasFromPreset(['conversation', 'files'], { axis: 'horizontal', ratio: 45 });
  invariant(horizontal, ['conversation', 'files']);
  assert.equal(horizontal.root.kind, 'split');
  assert.equal(horizontal.root.axis, 'horizontal');
  assert.equal(horizontal.root.ratio, 45);
  assert.equal(canvasGroups(horizontal.root).length, 2);

  const vertical = createCanvasFromPreset(['files', 'terminal'], { axis: 'vertical', ratio: 65 });
  invariant(vertical, ['files', 'terminal']);
  assert.equal(vertical.root.kind, 'split');
  assert.equal(vertical.root.axis, 'vertical');
  assert.equal(vertical.root.ratio, 65);

  const fallback = createCanvasFromPreset(['single']);
  invariant(fallback, ['single']);
  assert.equal(fallback.root.kind, 'group');
});

test('scoped resource tabs preserve distinct addressed resources within the same binding', () => {
  const { findScopedResourceTab } = helpers('components/workbenches/workbenchResources.tsx', ['findScopedResourceTab', 'getTabType'], {
    DEFAULT_RESOURCES: [{ id: 'conversation' }, { id: 'literature' }, { id: 'files' }, { id: 'terminal' }, { id: 'notes' }, { id: 'drafts' }, { id: 'outbox' }],
    MessageSquare: () => null,
  });
  const tabs = [
    { id: 'lit-1', type: 'literature', title: 'Paper A', url: 'custos://resource/literature?doc=paperA', workspaceId: 'ws-1', sessionId: 's-1', sourceId: 'src-paperA' },
    { id: 'lit-2', type: 'literature', title: 'Paper B', url: 'custos://resource/literature?doc=paperB', workspaceId: 'ws-1', sessionId: 's-1', sourceId: 'src-paperB' },
    { id: 'file-1', type: 'files', title: 'main.rs', url: 'custos://file?path=main.rs', workspaceId: 'ws-1', sessionId: 's-1' },
    { id: 'file-2', type: 'files', title: 'lib.rs', url: 'custos://file?path=lib.rs', workspaceId: 'ws-1', sessionId: 's-1' },
    { id: 'note-1', type: 'notes', title: 'Design', url: 'custos://notes?note=n-1&session=s-1', workspaceId: 'ws-1', sessionId: 's-1' },
    { id: 'note-2', type: 'notes', title: 'Research', url: 'custos://notes?note=n-2&session=s-1', workspaceId: 'ws-1', sessionId: 's-1' },
    { id: 'action-1', type: 'outbox', title: 'Approve draft', url: 'custos://outbox?action=a-1&task=t-1', workspaceId: 'ws-1', taskId: 't-1' },
    { id: 'action-2', type: 'outbox', title: 'Send report', url: 'custos://outbox?action=a-2&task=t-1', workspaceId: 'ws-1', taskId: 't-1' },
  ];
  const foundPaperA = findScopedResourceTab(tabs, 'literature', { workspaceId: 'ws-1', sessionId: 's-1', sourceId: 'src-paperA' });
  const foundPaperB = findScopedResourceTab(tabs, 'literature', { workspaceId: 'ws-1', sessionId: 's-1', sourceId: 'src-paperB' });
  assert.equal(foundPaperA?.id, 'lit-1');
  assert.equal(foundPaperB?.id, 'lit-2');
  assert.notEqual(foundPaperA?.id, foundPaperB?.id);

  const foundFile1 = findScopedResourceTab(tabs, 'files', { workspaceId: 'ws-1', sessionId: 's-1', url: 'custos://file?path=main.rs' });
  const foundFile2 = findScopedResourceTab(tabs, 'files', { workspaceId: 'ws-1', sessionId: 's-1', url: 'custos://file?path=lib.rs' });
  assert.equal(foundFile1?.id, 'file-1');
  assert.equal(foundFile2?.id, 'file-2');
  assert.notEqual(foundFile1?.id, foundFile2?.id);

  const foundNote1 = findScopedResourceTab(tabs, 'notes', { workspaceId: 'ws-1', sessionId: 's-1', url: 'custos://notes?note=n-1&session=s-1' });
  const foundNote2 = findScopedResourceTab(tabs, 'notes', { workspaceId: 'ws-1', sessionId: 's-1', url: 'custos://notes?note=n-2&session=s-1' });
  assert.equal(foundNote1?.id, 'note-1');
  assert.equal(foundNote2?.id, 'note-2');
  assert.notEqual(foundNote1?.id, foundNote2?.id);

  const foundAction1 = findScopedResourceTab(tabs, 'outbox', { workspaceId: 'ws-1', taskId: 't-1', url: 'custos://outbox?action=a-1&task=t-1' });
  const foundAction2 = findScopedResourceTab(tabs, 'outbox', { workspaceId: 'ws-1', taskId: 't-1', url: 'custos://outbox?action=a-2&task=t-1' });
  assert.equal(foundAction1?.id, 'action-1');
  assert.equal(foundAction2?.id, 'action-2');
  assert.notEqual(foundAction1?.id, foundAction2?.id);
});


test('scoped live run observer buffers active tokens and notifies run subscribers without global store churn', () => {
  const { scopedLiveRunStore } = helpers('context/app/scopedLiveRun.ts', ['scopedLiveRunStore', 'ScopedLiveRunRegistry'], { console });
  const runId = 'run-test-123';
  const received = [];

  const unsubscribe = scopedLiveRunStore.subscribe(runId, (snapshot) => {
    received.push(snapshot.text);
  });

  scopedLiveRunStore.emit(runId, { run_id: runId, status: 'running', text: 'Hello' });
  scopedLiveRunStore.emit(runId, { run_id: runId, status: 'running', text: 'Hello world' });

  assert.equal(received.length, 2);
  assert.equal(received[0], 'Hello');
  assert.equal(received[1], 'Hello world');
  assert.equal(scopedLiveRunStore.get(runId)?.text, 'Hello world');

  unsubscribe();
  scopedLiveRunStore.emit(runId, { run_id: runId, status: 'completed', text: 'Hello world finished' });
  assert.equal(received.length, 2); // Unsubscribed, does not receive further updates

  scopedLiveRunStore.clear(runId);
  assert.equal(scopedLiveRunStore.get(runId), undefined);
});


test('Screen tab isolation ensures new and existing screens do not leak tabs across workbenches or screens', () => {
  // Screen A: Engineering Dev Screen
  const tabsA = [
    { id: 'conv-a', type: 'conversation', title: 'Chat A' },
    { id: 'term-a', type: 'terminal', title: 'Terminal A' },
  ];
  let canvasA = createCanvas(tabsA.map(t => t.id));

  // Screen B: Research Lab Screen
  const tabsB = [
    { id: 'conv-b', type: 'conversation', title: 'Chat B' },
    { id: 'lab-b', type: 'lab', title: 'Lab B' },
  ];
  let canvasB = createCanvas(tabsB.map(t => t.id));

  // Invariant 1: Canvas A groups contain ONLY tabs from Screen A
  const groupsA = canvasGroups(canvasA.root);
  const tabIdsA = groupsA.flatMap(g => g.tabIds);
  assert.deepEqual(plain(tabIdsA).sort(), ['conv-a', 'term-a'].sort());
  assert.ok(!tabIdsA.includes('conv-b'));
  assert.ok(!tabIdsA.includes('lab-b'));

  // Invariant 2: Canvas B groups contain ONLY tabs from Screen B
  const groupsB = canvasGroups(canvasB.root);
  const tabIdsB = groupsB.flatMap(g => g.tabIds);
  assert.deepEqual(plain(tabIdsB).sort(), ['conv-b', 'lab-b'].sort());
  assert.ok(!tabIdsB.includes('conv-a'));
  assert.ok(!tabIdsB.includes('term-a'));

  // Invariant 3: Reconcile Canvas B with its own tabs MUST NOT inject tabs from Screen A
  const reconciledB = reconcileCanvas(canvasB, tabsB.map(t => t.id), 'conv-b');
  const reconciledTabIdsB = canvasGroups(reconciledB.root).flatMap(g => g.tabIds);
  assert.deepEqual(plain(reconciledTabIdsB).sort(), ['conv-b', 'lab-b'].sort());
  assert.ok(!reconciledTabIdsB.includes('conv-a'));
  assert.ok(!reconciledTabIdsB.includes('term-a'));

  // Invariant 4: Modifying Screen B (opening new tab 'lit-b') never pollutes Screen A
  const updatedTabsB = [...tabsB, { id: 'lit-b', type: 'literature', title: 'Paper B' }];
  const updatedCanvasB = reconcileCanvas(canvasB, updatedTabsB.map(t => t.id), 'lit-b');
  const finalIdsB = canvasGroups(updatedCanvasB.root).flatMap(g => g.tabIds);
  assert.deepEqual(plain(finalIdsB).sort(), ['conv-b', 'lab-b', 'lit-b'].sort());

  // Screen A remains strictly isolated
  const finalIdsA = canvasGroups(canvasA.root).flatMap(g => g.tabIds);
  assert.deepEqual(plain(finalIdsA).sort(), ['conv-a', 'term-a'].sort());
  assert.ok(!finalIdsA.includes('lit-b'));
});

test('Transport semantics: command ID preservation on retry, conservative effectful rejection, and normalizer parity', () => {
  const transport = helpers('api/transport.ts', [
    'READ_EXACT_METHODS',
    'READ_SUFFIXES',
    'RETRY_SAFE_SUFFIXES',
    'isReadMethod',
    'isRetrySafeMethod',
    'isTransportError',
    'generateCommandId',
    'prepareRequestParams',
    'evaluateRetry',
  ]);
  const normalizers = helpers('api/normalizers.ts', [
    'normalizeWorkspace',
  ]);

  // Invariant 1: Pure read method gets no command_id and is retry safe
  const readParams = transport.prepareRequestParams('v1.tasks.list', { session_id: 's-1' });
  assert.equal(readParams.command_id, undefined);
  const readRetry = transport.evaluateRetry('v1.tasks.list', readParams, new Error('channel closed'));
  assert.equal(readRetry.shouldRetry, true);
  assert.equal(readRetry.reason, 'idempotent_read');

  // Invariant 2: Mutation method generates command_id and preserves exact command_id across retries
  const initialParams = { title: 'Do work' };
  const preparedParams = transport.prepareRequestParams('v1.tasks.create', initialParams);
  assert.ok(typeof preparedParams.command_id === 'string' && preparedParams.command_id.startsWith('cmd_'));

  // Replaying with already assigned command_id MUST preserve it
  const replayParams = transport.prepareRequestParams('v1.tasks.create', preparedParams);
  assert.equal(replayParams.command_id, preparedParams.command_id);

  // Invariant 3: Mutation retry evaluation on transport error allows retry with preserved command_id
  const mutationRetry = transport.evaluateRetry('v1.tasks.create', preparedParams, new Error('IPC timeout'));
  assert.equal(mutationRetry.shouldRetry, true);
  assert.equal(mutationRetry.preserveCommandId, true);
  assert.equal(mutationRetry.reason, 'idempotent_command_id');

  // Invariant 4: Business rejection (e.g. Validation error, Conflict) is NEVER retried
  const businessError = new Error('Task title cannot be empty');
  const businessRetry = transport.evaluateRetry('v1.tasks.create', preparedParams, businessError);
  assert.equal(businessRetry.shouldRetry, false);
  assert.equal(businessRetry.reason, 'business_rejection');

  // Invariant 5: Effectful or interactive methods (e.g. pick_folder, probe) without command ID are not blindly retried
  const disconnect = new Error('channel closed');
  assert.equal(transport.evaluateRetry('v1.terminal.write', { command_id: 'cmd_input' }, disconnect).shouldRetry, false);
  assert.equal(transport.evaluateRetry('v1.tasks.create', { command_id: ' ' }, disconnect).shouldRetry, false);
  assert.equal(transport.evaluateRetry('v1.tasks.create', { command_id: 123 }, disconnect).shouldRetry, false);

  const effectfulRetry = transport.evaluateRetry('v1.workspaces.pick_folder', {}, new Error('IPC timeout'));
  assert.equal(effectfulRetry.shouldRetry, false);
  assert.equal(effectfulRetry.reason, 'effectful_no_retry');

  // Invariant 6: normalizeWorkspace correctly handles setup_failed wire format without crashing
  const failedWs = normalizers.normalizeWorkspace({
    id: 'ws-failed',
    status: { setup_failed: { reason: 'git clone failed' } },
  });
  assert.equal(failedWs.status, 'setup_failed');
  assert.equal(failedWs.status_reason, 'git clone failed');
});


test('workbench contribution registry filters active modes and isolates uninstalled domains', () => {
  const mockIcon = () => null;
  const { getActiveContributions, canonicalWorkbenchId, getWorkbenchForTabType } = helpers(
    'components/workbenches/registry.tsx',
    [
      'engineeringContribution',
      'researchContribution',
      'copilotContribution',
      'quantContribution',
      'getActiveContributions',
      'canonicalWorkbenchId',
      'getWorkbenchForTabType',
      'BUILTIN_CONTRIBUTIONS',
    ],
    { CopilotOwlIcon: mockIcon, CodingOwlIcon: mockIcon, ResearchOwlIcon: mockIcon, QuantOwlIcon: mockIcon, Code2: mockIcon, FlaskConical: mockIcon, Bot: mockIcon, Sparkles: mockIcon, TrendingUp: mockIcon, Download: mockIcon, AlertCircle: mockIcon }
  );

  // 1. Canonical alias resolution
  assert.equal(canonicalWorkbenchId('copilot'), 'assistant');
  assert.equal(canonicalWorkbenchId('assistant'), 'assistant');
  assert.equal(canonicalWorkbenchId('engineering'), 'coding');
  assert.equal(canonicalWorkbenchId('coding'), 'coding');
  assert.equal(canonicalWorkbenchId('research'), 'research');
  assert.equal(canonicalWorkbenchId('quant'), 'quant');

  // 2. Base installation preset: ONLY Assistant/Copilot is built-in; Coding, Research, Quant require install
  const baseContributions = getActiveContributions(['assistant']);
  const baseIds = baseContributions.map(c => c.canonicalId);
  assert.ok(baseIds.includes('assistant'));
  assert.equal(baseIds.includes('coding'), false);
  assert.equal(baseIds.includes('research'), false);
  assert.equal(baseIds.includes('quant'), false);

  // 3. Selective install: adding coding or quant activates only the installed workbench
  const codingContributions = getActiveContributions(['assistant', 'coding']);
  const codingIds = codingContributions.map(c => c.canonicalId);
  assert.ok(codingIds.includes('coding'));
  assert.equal(codingIds.includes('research'), false);
  assert.equal(codingIds.includes('quant'), false);

  const quantContributions = getActiveContributions(['assistant', 'quant']);
  const quantIds = quantContributions.map(c => c.canonicalId);
  assert.ok(quantIds.includes('quant'));
  assert.equal(quantIds.includes('coding'), false);
  assert.equal(quantIds.includes('research'), false);

  // 4. Tab domain isolation mapping
  assert.equal(getWorkbenchForTabType('literature'), 'research');
  assert.equal(getWorkbenchForTabType('synthesis'), 'research');
  assert.equal(getWorkbenchForTabType('alphastudio'), 'quant');
  assert.equal(getWorkbenchForTabType('tearsheet'), 'quant');
  assert.equal(getWorkbenchForTabType('files'), 'coding');
  assert.equal(getWorkbenchForTabType('drafts'), 'assistant');
  assert.equal(getWorkbenchForTabType('bots'), null); // cross-cutting shared tab
  assert.equal(getWorkbenchForTabType('notes'), null); // cross-cutting shared tab
  assert.equal(getWorkbenchForTabType('fleet'), null); // cross-cutting shared tab
  assert.equal(getWorkbenchForTabType('conversation'), null); // cross-cutting
  assert.equal(getWorkbenchForTabType('tasks'), null); // cross-cutting
});

test('notebook export preserves exact source and stream newlines', () => {
  const { notebookSourceLines } = helpers('components/workbenches/research/NotebookWorkbenchPane.tsx', ['notebookSourceLines']);
  for (const text of ['', 'hello', 'hello\n', '\n\n', 'a\r\nb\n', 'a\nb']) {
    assert.equal(notebookSourceLines(text).join(''), text);
  }
});

test('settings navigation preserves local runtime aliases and routes account tabs cleanly', () => {
  const values = [];
  const { useModalsSlice } = helpers('context/app/modals.ts', ['useModalsSlice'], {
    ACCOUNT_ROUTED_TABS: new Set(['github', 'quotas']),
    SETUP_ROUTED_TABS: new Set(['cloud', 'local', 'runtime', 'diagnostics', 'tools']),
    useState: value => [typeof value === 'function' ? value() : value, next => values.push(next)],
    useCallback: fn => fn,
    useMemo: fn => fn(),
    useEffect: () => { },
  });
  const modals = useModalsSlice({ showToast: () => { } });
  for (const tab of ['local', 'runtime', 'diagnostics', 'tools']) {
    values.length = 0;
    modals.openAiSetup(tab);
    assert.deepEqual(values, [tab, false, false, true]);
  }
  values.length = 0;
  modals.openAiSetup('cloud');
  assert.deepEqual(values, ['ai-accounts', false, false, true]);
  values.length = 0;
  modals.openSettings('github');
  assert.deepEqual(values, ['profile', false, false, true]);
});

test('worktree matching uses the physical checkout before the shared repository path', () => {
  const { normPath, getWorkspaceKindLocation, matchWorkspacePath } = helpers('components/shell/sidebar/types.ts', ['normPath', 'getWorkspaceKindLocation', 'matchWorkspacePath']);
  const secondary = { id: 'secondary', path: '/repo-task', kind: { type: 'git', repo_path: '/repo' } };
  assert.equal(matchWorkspacePath(secondary, '/repo'), false);
  assert.equal(matchWorkspacePath(secondary, '/repo-task/'), true);
  assert.equal(matchWorkspacePath({ kind: { type: 'git', repo_path: '/repo' } }, '/repo/'), true);
});

test('project tree never assigns a secondary checkout ID to the primary path or fabricates a startup root', () => {
  const { normPath, getWorkspaceKindLocation, matchWorkspacePath } = helpers('components/shell/sidebar/types.ts', ['normPath', 'getWorkspaceKindLocation', 'matchWorkspacePath']);
  const { useProjectGroups } = helpers('components/shell/sidebar/useProjectGroups.ts', ['useProjectGroups'], { useMemo: fn => fn(), normPath, matchWorkspacePath });
  const base = { currentProject: '', currentProjectPath: '/repo', workspaces: [], allSessions: [], filterQuery: '', filterActiveOnly: false, getAgentActivity: () => null };
  assert.equal(useProjectGroups(base).length, 0);
  const workspaces = [
    { id: 'primary', path: '/repo', status: 'ready', kind: { type: 'git', repo_path: '/repo' } },
    { id: 'secondary', path: '/repo-task', status: 'ready', kind: { type: 'git', repo_path: '/repo' } },
  ];
  const groups = useProjectGroups({ ...base, workspaces, effectiveDetection: { name: 'Project', sub_repositories: [{ name: 'Repo', path: '/repo', branch: 'main', worktrees: [{ path: '/repo-task', branch: 'task', is_main: false }] }] } });
  assert.deepEqual(Array.from(groups[0].workspaces[0].worktrees, item => [item.id, item.path]), [['primary', '/repo'], ['secondary', '/repo-task']]);
  // Closed/removed projects never reappear via sub_repositories or Other Workspaces
  assert.equal(
    useProjectGroups({
      ...base,
      workspaces,
      removedPaths: new Set(['/repo']),
      effectiveDetection: { name: 'Project', sub_repositories: [{ name: 'Repo', path: '/repo', branch: 'main' }] },
    }).length,
    0,
  );
});

test('supervision success rate excludes unfinished runs and never invents an empty 100 percent', () => {
  const { recordedSuccessRate } = helpers('app/dashboard/page.tsx', ['recordedSuccessRate']);
  assert.equal(recordedSuccessRate([]), null);
  assert.equal(recordedSuccessRate([{ status: 'running' }, { status: 'unknown' }]), null);
  assert.equal(recordedSuccessRate([{ status: 'completed' }, { status: 'failed' }, { status: 'running' }]), 50);
  assert.equal(recordedSuccessRate([{ status: 'COMPLETED' }, { status: 'cancelled' }]), 50);
  assert.equal(recordedSuccessRate([{ status: 'failed' }]), 0);
});

test('notebook import validates source types and never presents foreign execution counts as local runs', () => {
  const { importNotebookCells } = helpers('components/workbenches/research/NotebookWorkbenchPane.tsx', ['importNotebookCells']);
  for (const invalid of [null, {}, { cells: [null] }, { cells: [{ cell_type: 'code', source: [{}] }] }, { cells: [{ cell_type: 'raw', source: 'raw data' }] }]) {
    assert.throws(() => importNotebookCells(invalid, 'session'));
  }
  const cells = importNotebookCells({ cells: [{ cell_type: 'code', source: ['a\n', 'b'], execution_count: 99 }, { cell_type: 'markdown', source: '# Notes' }] }, 'session');
  assert.equal(cells[0].session_id, 'session');
  assert.equal(cells[0].cell_index, 0);
  assert.equal(cells[0].source, 'a\nb');
  assert.equal(cells[0].execution_count, null);
  assert.equal(cells[0].status, 'idle');
  assert.equal(cells[1].source, '# Notes');
});

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const notebookPath = 'components/workbenches/research/NotebookWorkbenchPane.tsx';
const namedHandler = (path, name, globals) => nestedHandler(path, node => ts.isVariableDeclaration(node) && node.name.getText() === name, globals);

test('notebook save keeps newer shared edits and suppresses duplicate saves', async () => {
  const request = deferred();
  const cells = [{ id: 'c', source: 'old' }];
  const newer = [{ id: 'c', source: 'new' }];
  const edits = new Map([['session::notebook', cells]]);
  const dirty = [];
  let writes = 0;
  const save = namedHandler(notebookPath, 'save', {
    sessionId: 'session', notebookId: 'notebook', key: 'session::notebook', cells, loadStatus: 'loaded',
    generation: { current: 1 }, saveInFlight: { current: false }, notebookEdits: edits,
    setSaving: () => { }, setError: () => { }, setDirty: value => dirty.push(value),
    daemonClient: { saveNotebookCells: () => { writes++; return request.promise; } },
    window: { dispatchEvent: () => assert.fail('Must not broadcast old cells over newer edits') },
  });
  const first = save();
  assert.equal(await save(), false);
  edits.set('session::notebook', newer);
  request.resolve({ saved: true });
  assert.equal(await first, false);
  assert.equal(writes, 1);
  assert.equal(edits.get('session::notebook'), newer);
  assert.deepEqual(dirty, [true]);
});

test('late notebook save cannot change another notebook or release its save lock', async () => {
  const request = deferred();
  const generation = { current: 1 }, saveInFlight = { current: false };
  const calls = [];
  const save = namedHandler(notebookPath, 'save', {
    sessionId: 's', notebookId: 'a', key: 's::a', cells: [], loadStatus: 'loaded', generation, saveInFlight,
    notebookEdits: new Map(), setSaving: v => calls.push(['saving', v]), setError: v => calls.push(['error', v]), setDirty: v => calls.push(['dirty', v]),
    daemonClient: { saveNotebookCells: () => request.promise },
  });
  const pending = save();
  generation.current++;
  calls.length = 0;
  request.reject(new Error('Old notebook disconnected'));
  assert.equal(await pending, false);
  assert.deepEqual(calls, []);
  assert.equal(saveInFlight.current, true);
});

test('notebook run never dispatches code after navigation during save', async () => {
  const request = deferred();
  const generation = { current: 1 }, busy = { current: false };
  const run = namedHandler(notebookPath, 'run', {
    sessionId: 's', notebookId: 'a', cells: [{ id: 'c', source: 'print(1)', cell_type: 'code' }], previewCellId: 'c',
    workspace: { id: 'checkout-a' }, loadStatus: 'loaded', busy, saveInFlight: { current: false }, generation,
    setPreviewCellId: () => { }, setRunning: () => { }, setError: () => assert.fail('Stale errors must not reach the next notebook'),
    save: () => request.promise, daemonClient: { executeNotebookCell: () => assert.fail('Must not execute after scope change') },
  });
  const pending = run();
  generation.current++;
  request.resolve(true);
  await pending;
  assert.equal(busy.current, true, 'Old completion must not clear a new scope lock');
});

test('late kernel reset cannot replace another notebook runtime state', async () => {
  const request = deferred();
  const generation = { current: 1 }, calls = [];
  const reset = namedHandler(notebookPath, 'reset', {
    sessionId: 's', notebookId: 'a', busy: { current: false }, saveInFlight: { current: false }, loadStatus: 'loaded', generation,
    setSaving: v => calls.push(v), setKernel: v => calls.push(v), setError: v => calls.push(v),
    daemonClient: { resetNotebookKernel: () => request.promise },
  });
  const pending = reset(); generation.current++; calls.length = 0;
  request.resolve({ epoch: 99 }); await pending;
  assert.deepEqual(calls, []);
});

const workspacesPath = 'context/app/workspaces.ts';
test('workspace refresh clears deleted selections and chooses a canonical ready workspace', async () => {
  const selected = [], lists = [];
  const activeWorkspaceIdRef = { current: 'deleted' };
  let list = [{ id: 'archived', status: 'archived' }, { id: 'failed', status: 'failed' }, { id: 'ready', status: 'ready' }];
  const refresh = namedHandler(workspacesPath, 'refreshWorkspaces', {
    useCallback: fn => fn, refreshSeqRef: { current: 0 }, activeWorkspaceIdRef,
    daemonClient: { listWorkspaces: async () => list }, setWorkspaces: v => lists.push(v),
    setActiveWorkspaceId: id => { selected.push(id); activeWorkspaceIdRef.current = id; },
  });
  await refresh(); assert.deepEqual(selected, ['ready']); assert.equal(lists[0].length, 2);
  list = []; await refresh(); assert.deepEqual(selected, ['ready', '']);
});

test('out-of-order workspace refresh cannot restore an obsolete list or selection', async () => {
  const first = deferred(), second = deferred(), lists = [], selected = [];
  let requests = 0;
  const refresh = namedHandler(workspacesPath, 'refreshWorkspaces', {
    useCallback: fn => fn, refreshSeqRef: { current: 0 }, activeWorkspaceIdRef: { current: '' },
    daemonClient: { listWorkspaces: () => ++requests === 1 ? first.promise : second.promise },
    setWorkspaces: v => lists.push(v), setActiveWorkspaceId: v => selected.push(v),
  });
  const old = refresh(), latest = refresh();
  second.resolve([{ id: 'new', status: 'ready' }]); await latest;
  first.resolve([{ id: 'old', status: 'ready' }]); await old;
  assert.equal(lists.length, 1); assert.equal(lists[0][0].id, 'new'); assert.deepEqual(selected, ['new']);
});

test('clearing workspace selection removes canonical and legacy stored identities', () => {
  const storage = new Map([['active', 'old'], ['legacy', 'older']]);
  const ref = { current: 'old' };
  const select = namedHandler(workspacesPath, 'setActiveWorkspaceId', {
    useCallback: fn => fn, activeWorkspaceIdRef: ref, setActiveWorkspaceIdState: () => { }, onModelSelect: undefined,
    STORAGE_KEY_ACTIVE_WORKSPACE: 'active', LEGACY_STORAGE_KEY_ACTIVE_WORKSPACE: 'legacy',
    localStorage: { removeItem: key => storage.delete(key) },
  });
  select(''); assert.equal(ref.current, ''); assert.equal(storage.size, 0);
});

test('startup detection cannot replace a project opened while detection was pending', async () => {
  const request = deferred(), detectionSeqRef = { current: 1 }, writes = [];
  const init = namedHandler(workspacesPath, 'initWorkspace', {
    cancelled: false, seq: 1, detectionSeqRef, localStorage: { getItem: () => '/old' },
    daemonClient: { detectWorkspace: () => request.promise }, setActiveDetection: v => writes.push(v),
  });
  const pending = init(); detectionSeqRef.current++;
  request.resolve({ is_git: true, name: 'Old project' }); await pending;
  assert.deepEqual(writes, []);
});

test('failed workspace registry reads never authorize startup auto-registration', async () => {
  let creations = 0;
  const init = namedHandler(workspacesPath, 'initWorkspace', {
    cancelled: false, seq: 1, detectionSeqRef: { current: 1 },
    localStorage: { getItem: () => '/repo', setItem: () => { } },
    daemonClient: { detectWorkspace: async () => ({ is_git: true, name: 'Repo', root_path: '/repo' }), listWorkspaces: async () => { throw new Error('offline'); }, createWorkspace: async () => { creations++; } },
    setActiveDetection: () => { }, setCurrentProject: () => { }, onProjectRegistered: () => { },
  });
  await init(); assert.equal(creations, 0);
});

test('supervision reports failed reads without erasing previously loaded data or claiming a fresh sync', async () => {
  const state = { sessions: ['previous'], tasks: ['previous'], runs: ['previous'], overview: 'previous', updated: 123 };
  const errors = [];
  const refresh = namedHandler('app/dashboard/page.tsx', 'refresh', {
    useCallback: fn => fn, inFlight: { current: false }, mounted: { current: true }, setLoading: () => { },
    daemonClient: {
      listSessions: async () => { throw new Error('sessions offline'); }, getSupervisionOverview: async () => { throw new Error('overview offline'); },
      listSupervisionRuns: async () => { throw new Error('runs offline'); }, listSupervisionFindings: async () => ({ findings: [] }), listTasks: async () => { throw new Error('tasks offline'); },
    },
    setRemoteSessions: v => { state.sessions = v; }, setTasks: v => { state.tasks = v; }, setTelemetryRuns: v => { state.runs = v; },
    setOverview: v => { state.overview = v; }, setUpdatedAt: v => { state.updated = v; }, setAllFindings: () => { },
    setSessionRuns: () => assert.fail('Unavailable sessions must not clear prior runs'), setFailures: () => { }, setError: value => errors.push(value),
  });
  await refresh();
  assert.deepEqual(state, { sessions: ['previous'], tasks: ['previous'], runs: ['previous'], overview: 'previous', updated: 123 });
  assert.match(errors[0], /Sessions:.*sessions offline/); assert.match(errors[0], /Tasks:.*tasks offline/);
});

test('partial supervision refresh preserves only failed sessions and removes deleted session history', async () => {
  let rows = [{ run_id: 'old-a', sessionId: 'a' }, { run_id: 'old-b', sessionId: 'b' }, { run_id: 'deleted', sessionId: 'removed' }];
  const refresh = namedHandler('app/dashboard/page.tsx', 'refresh', {
    useCallback: fn => fn, inFlight: { current: false }, mounted: { current: true }, setLoading: () => { },
    daemonClient: { listSessions: async () => [{ id: 'a' }, { id: 'b' }], getSupervisionOverview: async () => ({}), listSupervisionRuns: async () => ({ runs: [] }), listSupervisionFindings: async () => ({ findings: [] }), listTasks: async () => [] },
    loadSupervisionRuns: async () => ({ rows: [{ run_id: 'new-a', sessionId: 'a' }], failures: ['b'] }),
    setRemoteSessions: () => { }, setOverview: () => { }, setTelemetryRuns: () => { }, setAllFindings: () => { }, setTasks: () => { }, setFailures: () => { }, setError: () => { },
    setSessionRuns: update => { rows = update(rows); }, setUpdatedAt: () => assert.fail('Partial coverage is not a complete sync'),
  });
  await refresh(); assert.deepEqual(plain(rows), [{ run_id: 'new-a', sessionId: 'a' }, { run_id: 'old-b', sessionId: 'b' }]);
});

test('returning from Supervision restores the last exact working route', () => {
  const paths = [];
  const open = namedHandler('components/shell/ActivityRail.tsx', 'handleOpenExplorer', {
    studio: false, closeManagement: () => { }, navigate: path => paths.push(path),
    lastWorkingRoute: { current: '/studio/session-a?view=tasks&task=task-a' },
    app: { setIsRecentActivityOpen: () => { }, isSidebarCollapsed: false },
  });
  open(); assert.deepEqual(paths, ['/studio/session-a?view=tasks&task=task-a']);
});

const notesPath = 'components/workbenches/shared/NotesWorkbenchPane.tsx';
test('note save preserves edits typed while the request is pending and cannot send a duplicate', async () => {
  const request = deferred(), dirty = [], selected = [];
  const current = { title: 'Note', content: 'old', tagsInput: '', selectedNoteId: 'a', isDirty: true, sessionId: 's' };
  const latestStateRef = { current }, drafts = new Map();
  let writes = 0;
  const save = namedHandler(notesPath, 'executeSave', {
    useCallback: fn => fn, onShowToast: undefined, mounted: { current: true }, saveInFlight: { current: false }, latestStateRef,
    title: 'Note', content: 'old', tagsInput: '', selectedNoteId: 'a', sessionId: 's', newDraftKey: 'new:s', noteDrafts: drafts, listGeneration: { current: 0 },
    setIsSaving: () => { }, setError: () => { }, setIsDirty: value => dirty.push(value), setSelectedNoteId: id => selected.push(id), setJustSaved: () => { }, setNotes: () => { }, setTimeout: () => { },
    daemonClient: { saveNote: () => { writes++; return request.promise; }, listNotes: async () => [] },
  });
  const pending = save({ silent: true }); await save({ silent: true });
  latestStateRef.current = { ...current, content: 'newer' };
  request.resolve({ id: 'a', title: 'Note', version: 2 }); await pending;
  assert.equal(writes, 1); assert.deepEqual(dirty, [true]); assert.deepEqual(selected, ['a']); assert.equal(drafts.get('a').content, 'newer');
});

test('late note save cannot select a different note or mark its draft clean', async () => {
  const request = deferred(), updates = [];
  const latestStateRef = { current: { title: 'A', content: 'a', tagsInput: '', selectedNoteId: 'a' } };
  const save = namedHandler(notesPath, 'executeSave', {
    useCallback: fn => fn, onShowToast: undefined, mounted: { current: true }, saveInFlight: { current: false }, latestStateRef,
    title: 'A', content: 'a', tagsInput: '', selectedNoteId: 'a', sessionId: 's', newDraftKey: 'new:s', noteDrafts: new Map(), listGeneration: { current: 0 },
    setIsSaving: () => { }, setError: () => { }, setIsDirty: value => updates.push(value), setSelectedNoteId: id => updates.push(id), setJustSaved: () => { }, setNotes: () => { },
    daemonClient: { saveNote: () => request.promise, listNotes: async () => [] },
  });
  const pending = save({ silent: true }); latestStateRef.current = { title: 'B', content: 'b', tagsInput: '', selectedNoteId: 'b' };
  request.resolve({ id: 'a', title: 'A', version: 2 }); await pending;
  assert.deepEqual(updates, []);
});

test('note version history ignores a response for a previously selected note', async () => {
  const request = deferred(), latestStateRef = { current: { selectedNoteId: 'a' } }, updates = [];
  const history = namedHandler(notesPath, 'fetchHistory', {
    selectedNoteId: 'a', mounted: { current: true }, latestStateRef,
    daemonClient: { listNoteVersions: () => request.promise }, setVersions: v => updates.push(v), setShowHistory: v => updates.push(v),
  });
  const pending = history(); latestStateRef.current.selectedNoteId = 'b'; request.resolve([{ version: 1 }]); await pending;
  assert.deepEqual(updates, []);
});

test('file staging completion cannot reload the previously selected workspace over a new tree', async () => {
  const request = deferred(), treeGeneration = { current: 1 };
  let reloads = 0;
  const stage = namedHandler('components/workbenches/coding/FilesChangesPane/useFilesChangesData.ts', 'handlePrimaryAction', {
    selectedWorkspaceId: 'a', selectedPath: 'file.ts', currentDiffEntry: null, treeGeneration, dataLoadError: null, fileDiffError: null,
    setActionInProgress: () => { }, onShowToast: () => { }, loadData: async () => { reloads++; },
    daemonClient: { stageWorkspaceFile: () => request.promise },
  });
  const pending = stage(); treeGeneration.current++; request.resolve(); await pending; assert.equal(reloads, 0);
});


test('desktop Tauri launcher resolves the native directory independently of the caller directory', () => {
  const launcher = new URL('../../apps/desktop/ui/bin/tauri-runner.mjs', import.meta.url);
  const output = execFileSync(process.execPath, [fileURLToPath(launcher), '--version'], { cwd: tmpdir(), encoding: 'utf8' });
  assert.match(output, /tauri-cli \d/);
});

test('retrying a new note after an uncertain response retains the same daemon record ID', async () => {
  const ids = [], newNoteId = { current: null };
  const current = { title: 'New note', content: 'draft', tagsInput: '', selectedNoteId: null };
  const save = namedHandler(notesPath, 'executeSave', {
    useCallback: fn => fn, onShowToast: undefined, mounted: { current: true }, saveInFlight: { current: false }, latestStateRef: { current }, newNoteId,
    title: 'New note', content: 'draft', tagsInput: '', selectedNoteId: null, sessionId: 's', newDraftKey: 'new:s',
    setIsSaving: () => { }, setError: () => { }, crypto: { randomUUID: () => 'stable-note-id' },
    daemonClient: { saveNote: async params => { ids.push(params.id); throw new Error('Response lost'); } },
  });
  await save({ silent: true }); await save({ silent: true });
  assert.deepEqual(ids, ['stable-note-id', 'stable-note-id']);
});

test('new note draft restoration retains its ID, empty content and title', () => {
  const values = {}, newNoteId = { current: null };
  const create = namedHandler(notesPath, 'startNewNote', {
    latestStateRef: { current: { isDirty: false } }, newDraftKey: 'new:s', newNoteId,
    noteDrafts: new Map([['new:s', { id: 'pending-id', title: 'Draft', content: '', tagsInput: 'tag' }]]),
    crypto: { randomUUID: () => assert.fail('Restoration must preserve the draft ID') },
    setSelectedNoteId: id => { values.id = id; }, setTitle: v => { values.title = v; }, setContent: v => { values.content = v; }, setTagsInput: v => { values.tags = v; }, setIsDirty: v => { values.dirty = v; }, setShowHistory: () => { },
  });
  create(); assert.deepEqual(values, { id: null, title: 'Draft', content: '', tags: 'tag', dirty: true }); assert.equal(newNoteId.current, 'pending-id');
});

test('successful notebook save clears only its exact draft and notifies peer views', async () => {
  const cells = [{ id: 'cell' }], edits = new Map([['s::a', cells], ['s::b', []]]), events = [], dirty = [];
  const save = namedHandler(notebookPath, 'save', {
    sessionId: 's', notebookId: 'a', key: 's::a', cells, loadStatus: 'loaded', generation: { current: 1 }, saveInFlight: { current: false }, notebookEdits: edits,
    setSaving: () => { }, setError: () => { }, setDirty: value => dirty.push(value),
    daemonClient: { saveNotebookCells: async () => ({ saved: true }) },
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init.detail; } }, window: { dispatchEvent: event => events.push(event) },
  });
  assert.equal(await save(), true); assert.equal(edits.has('s::a'), false); assert.equal(edits.has('s::b'), true);
  assert.deepEqual(dirty, [false]); assert.equal(events[0].detail.key, 's::a'); assert.equal(events[0].detail.cells, cells);
});


test('Tauri frontend hooks resolve the UI package from the CLI actual hook directory', () => {
  const native = new URL('../../apps/desktop/native/', import.meta.url);
  const config = JSON.parse(fs.readFileSync(new URL('tauri.conf.json', native), 'utf8'));
  const launcher = fileURLToPath(new URL('../../apps/desktop/ui/bin/tauri-runner.mjs', import.meta.url));
  const probe = spawnSync(process.execPath, [launcher, 'dev', '--no-watch', '--config', JSON.stringify({ build: { beforeDevCommand: 'node -e "console.log(process.cwd());process.exit(42)"' } })], {
    cwd: tmpdir(),
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: [path.join(homedir(), '.cargo', 'bin'), process.env.PATH].filter(Boolean).join(path.delimiter),
    },
  });
  assert.equal(probe.status, 42, 'Probe must stop in the frontend hook before native compilation or launch');
  const directory = probe.stdout.trim().split(/\r?\n/).find(line => path.isAbsolute(line));
  assert.ok(directory, probe.stdout + probe.stderr);
  const frontendPackage = fileURLToPath(new URL('../../apps/desktop/ui/package.json', import.meta.url));
  for (const hook of [config.build.beforeDevCommand, config.build.beforeBuildCommand]) {
    const prefix = hook.match(/--prefix\s+(\S+)/)?.[1];
    assert.ok(prefix);
    assert.equal(path.resolve(directory, prefix, 'package.json'), frontendPackage);
  }
  assert.equal(path.resolve(fileURLToPath(native), config.build.frontendDist), path.dirname(frontendPackage) + path.sep + 'dist');
});

test('folder-open refresh cannot select an old checkout after a newer project is opened', async () => {
  const waiting = deferred(), entered = deferred(), selected = [], detectionSeqRef = { current: 0 };
  const open = namedHandler(workspacesPath, 'handleOpenFolderDirect', {
    useCallback: fn => fn, detectionSeqRef, setActiveDetection: () => { },
    daemonClient: { pickFolder: async () => '/old', detectWorkspace: async () => ({ is_git: true, name: 'Old', root_path: '/old' }), createWorkspace: async () => ({ id: 'old' }) },
    handleProjectOpened: () => { detectionSeqRef.current++; },
    refreshWorkspaces: () => { entered.resolve(); return waiting.promise; },
    setActiveWorkspaceId: id => selected.push(id), showToast: () => { }, onOpenProjectFallback: undefined,
  });
  const pending = open(); await entered.promise; detectionSeqRef.current++;
  waiting.resolve([{ id: 'old' }]); await pending; assert.deepEqual(selected, []);
});

test('Boss and Bots Custos mascot system uses 16 original mascots, legacy alias migration, and SVG role outfits (zero Orca sprites)', () => {
  const src = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/workbenches/bots/BotAvatar.tsx', import.meta.url), 'utf8');
  const outfits = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/workbenches/bots/CustosBotOutfits.tsx', import.meta.url), 'utf8');
  assert.match(src, /'snowy-owl'/);
  assert.match(src, /'red-fox'/);
  assert.match(src, /resolveCustosMascotId/);
  assert.match(src, /\/custos-mascots\/\$\{mascotId\}\.webp/);
  assert.doesNotMatch(src, /\/bot-mascots\//);
  assert.match(outfits, /export const BotOutfitOverlay/);
});

test('Boss companion exposes 2-tab BOT_INSPECTOR_TABS and keeps bots out of masterListTabTypes', () => {
  const reg = fs.readFileSync(new URL('../../apps/desktop/ui/src/architecture/workbenchRegistry.ts', import.meta.url), 'utf8');
  assert.match(reg, /id: 'bot_activity', label: 'Command'/);
  assert.match(reg, /id: 'bot_scope', label: 'Scope'/);
  assert.doesNotMatch(reg, /masterListTabTypes:\s*\[[^\]]*'bots'/);
  assert.doesNotMatch(reg, /Agent Activity/);
  const cluster = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/workbenches/bots/BotDelegationCluster.tsx', import.meta.url), 'utf8');
  assert.match(cluster, /act\?\.kind === 'tool_input'/);
  assert.match(cluster, /act\?\.kind === 'tool_output'/);
  assert.match(cluster, /Array\.isArray\(payload\.calls\)/);
});

test('Dedicated Boss & Bots Room (/bots) separates Maker Workspaces from Manager Delegation cleanly', () => {
  const app = fs.readFileSync(new URL('../../apps/desktop/ui/src/App.tsx', import.meta.url), 'utf8');
  const wsSidebar = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/shell/WorkspaceSidebar.tsx', import.meta.url), 'utf8');
  const rail = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/shell/ActivityRail.tsx', import.meta.url), 'utf8');
  assert.match(app, /path="bots" element={<BotsRoomPage \/>}/);
  assert.doesNotMatch(wsSidebar, /<SidebarBotsSection/);
  assert.match(rail, /buildBossRoomRoute\(\{ personaId: 'boss' \}\)/);
});

test('Boss & Bots SADE Redesign enforces zero repo picker, multi-thread sidebar, Working bucket, and Worker dispatch cards', () => {
  const dock = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/workbenches/bots/BotApprovalDock.tsx', import.meta.url), 'utf8');
  const composer = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/workbenches/bots/BotRoomComposer.tsx', import.meta.url), 'utf8');
  const companion = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/shell/right-sidebar/BotCompanionPanel.tsx', import.meta.url), 'utf8');
  const pane = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/workbenches/bots/BotsWorkbenchPane.tsx', import.meta.url), 'utf8');
  const header = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/workbenches/bots/BotRoomHeader.tsx', import.meta.url), 'utf8');
  const page = fs.readFileSync(new URL('../../apps/desktop/ui/src/app/bots/page.tsx', import.meta.url), 'utf8');
  const cluster = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/workbenches/bots/BotDelegationCluster.tsx', import.meta.url), 'utf8');
  const threads = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/workbenches/bots/BotSidebarThreadList.tsx', import.meta.url), 'utf8');
  assert.match(dock, /<SecuritySurface/);
  assert.match(dock, /Approve All Safe/);
  assert.match(composer, /role="listbox"/);
  assert.match(composer, /<ModelSelector/);
  assert.match(composer, /if \(mode !== 'room' && !isBoss\) return null;/);
  assert.match(companion, /workingItems/);
  assert.match(companion, /onOpenWorkspaceInStudio/);
  const botHelpers = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/workbenches/bots/botsProfileHelpers.ts', import.meta.url), 'utf8');
  assert.match(botHelpers, /chosen_topology/);
  assert.match(pane, /listPersonaThreads/);
  assert.match(pane, /clearPersonaRoom/);
  assert.doesNotMatch(header, /<select/);
  assert.doesNotMatch(page, /Scoped workspace:/);
  assert.match(cluster, /spawn_worker/);
  assert.match(cluster, /propose_specialist_bot/);
  assert.match(threads, /New Topic Thread/);
});

test('UI cohesion: 1-worktree repos collapse with localStorage persistence, flush h-9 chrome, and zero py-0.2', () => {
  const tree = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/shell/sidebar/EngineeringWorkspaceTree.tsx', import.meta.url), 'utf8');
  const ws = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/shell/WorkspaceSidebar.tsx', import.meta.url), 'utf8');
  const header = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/shell/sidebar/SidebarHeaderBar.tsx', import.meta.url), 'utf8');
  const footer = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/shell/sidebar/SidebarFooterBar.tsx', import.meta.url), 'utf8');
  const lifecycle = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/shell/sidebar/useSidebarLifecycle.ts', import.meta.url), 'utf8');
  const bots = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/workbenches/bots/BotsRoomSidebar.tsx', import.meta.url), 'utf8');
  const dock = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/shell/right-sidebar/DockPrimitives.tsx', import.meta.url), 'utf8');
  assert.match(tree, /ws\.worktrees\.length > 0/);
  assert.doesNotMatch(tree, /Create new worktree\.\.\./);
  assert.match(ws, /custos\.sidebar\.expanded-repos/);
  assert.match(header, /flex h-9 shrink-0 items-center justify-between/);
  assert.match(footer, /Hidden \(/);
  assert.match(lifecycle, /archiveWorkspace/);
  assert.match(lifecycle, /custos:sleep-workspace/);
  assert.match(bots, /CollapsibleSection/);
  assert.match(bots, /BotSidebarThreadList/);
  assert.match(dock, /CollapsibleSection/);
  assert.doesNotMatch(tree, /\bpy-0\.2\b/);
  assert.doesNotMatch(bots, /\bpy-0\.2\b/);
});

test('Sovereign Stage Artifacts: sandboxed iframe without allow-same-origin, React/Mermaid/SVG runners, hljs Code + Version Diff, and chat wiring', () => {
  const stagePanel = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/stage/SovereignStagePanel.tsx', import.meta.url), 'utf8');
  const stageBridge = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/stage/stageBridge.ts', import.meta.url), 'utf8');
  const docs = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/chat/artifacts/artifactSandboxDocs.ts', import.meta.url), 'utf8');
  const codeDiff = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/chat/artifacts/ArtifactCodeAndDiffView.tsx', import.meta.url), 'utf8');
  const types = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/chat/artifacts/artifactTypes.ts', import.meta.url), 'utf8');
  const stageContext = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/stage/StageContext.tsx', import.meta.url), 'utf8');
  const stageShelf = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/stage/StageShelfMenu.tsx', import.meta.url), 'utf8');
  const taskDeliverables = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/tasks/TaskDeliverables.tsx', import.meta.url), 'utf8');
  const botChat = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/workbenches/bots/BotRoomChat.tsx', import.meta.url), 'utf8');
  const studioChat = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/chat/ConversationPane.tsx', import.meta.url), 'utf8');
  assert.match(stagePanel, /sandbox="allow-scripts"/);
  assert.doesNotMatch(stagePanel, /allow-same-origin/);
  assert.doesNotMatch(docs, /allow-same-origin/);
  assert.match(docs, /buildSandboxedReactDoc/);
  assert.match(docs, /buildSandboxedMermaidDoc/);
  assert.match(docs, /detectHostDarkTheme/);
  assert.match(codeDiff, /hljs\.highlight/);
  assert.match(codeDiff, /ArtifactDiffView/);
  assert.match(stageBridge, /custos-artifact-error/);
  assert.match(stagePanel, /dispatchStageBridgeMessage/);
  assert.match(types, /publish_artifact/);
  assert.match(types, /buildArtifactCatalog/);
  assert.doesNotMatch(botChat, /<ArtifactPreviewPane/);
  assert.doesNotMatch(studioChat, /<ArtifactPreviewPane/);
  assert.match(botChat, /useOptionalStage/);
  assert.match(studioChat, /useOptionalStage/);
  assert.match(stageContext, /refreshRequestGeneration\.current/);
  assert.match(stageContext, /Could not refresh deliverables\. Showing the last loaded list\./);
  assert.match(stageContext, /version: b\.version/);
  assert.match(stageShelf, /Could not load deliverables\. Refresh to retry\./);
  assert.match(taskDeliverables, /Loading deliverables…/);
  assert.match(taskDeliverables, /setRetryKey/);
  assert.match(taskDeliverables, /Showing the last loaded list\./);
});

test('Product audit invariants: real Storage Management settings, global Cmd+K palette, non-hijacking Artifacts, and no read-only View Diff', () => {
  const storageUi = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/modals/settings/StorageManagementSection.tsx', import.meta.url), 'utf8');
  const settingsModal = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/modals/settings/SettingsModal.tsx', import.meta.url), 'utf8');
  const artifactHook = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/chat/artifacts/useArtifactPane.ts', import.meta.url), 'utf8');
  const actionCard = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/chat/AgentActionCard.tsx', import.meta.url), 'utf8');
  assert.match(storageUi, /getStorageStats/);
  assert.match(storageUi, /pruneStorage/);
  assert.match(settingsModal, /StorageManagementSection/);
  assert.match(rootLayoutSource, /<CommandPalette/);
  assert.match(artifactHook, /rec\.source === 'tool'/);
  assert.match(actionCard, /mutatingTool|write_file|edit_file/);
});

test('Standardized workspace tabs: worktree-scoped tab isolation, singleton Tasks/Chat dedupe, cross-workbench auto-routing, and single-source Quick Launch', () => {
  const canvasLayout = fs.readFileSync(new URL('../../apps/desktop/ui/src/context/app/canvas_layout.ts', import.meta.url), 'utf8');
  const router = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/shell/useWorkspaceTabRouter.ts', import.meta.url), 'utf8');
  const quickLaunch = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/workbenches/TabQuickLaunchMenu.tsx', import.meta.url), 'utf8');
  const { canonicalTabType } = helpers('components/workbenches/workbenchResources.tsx', ['canonicalTabType']);
  assert.equal(canonicalTabType('chat'), 'conversation');
  assert.equal(canonicalTabType('task'), 'tasks');
  assert.equal(canonicalTabType('claims'), 'findings');
  assert.equal(canonicalTabType('alphastudio'), 'alpha');
  assert.equal(canonicalTabType('changes'), 'files');
  assert.match(canvasLayout, /JSON\.stringify\(\[currentProject, activeWorkbench, workspaceScope\]\)/);
  assert.match(canvasLayout, /sanitizeScopeTabs/);
  assert.match(router, /resolveOwnerForTab/);
  assert.match(router, /pendingRouteRef/);
  assert.doesNotMatch(router, /Tasks #\$\{count\}/);
  assert.match(quickLaunch, /workbenchRegistry\.resolve\(mode\)/);
  assert.doesNotMatch(quickLaunch, /More surfaces/);
});

test('Decluttered calm UI: workbench owl mascots preserved, no redundant rail/topbar/composer controls, default-closed Right Inspector, and minimal status bar', () => {
  const rail = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/shell/ActivityRail.tsx', import.meta.url), 'utf8');
  const composer = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/chat/UnifiedComposer.tsx', import.meta.url), 'utf8');
  const desk = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/chat/CopilotLiveDesk.tsx', import.meta.url), 'utf8');
  const canvasLayout = fs.readFileSync(new URL('../../apps/desktop/ui/src/context/app/canvas_layout.ts', import.meta.url), 'utf8');
  const conversationHero = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/chat/ConversationWelcomeHero.tsx', import.meta.url), 'utf8');
  assert.match(conversationHero, /WorkbenchOwlIcon/);
  assert.match(appTopBarSource, /custos-owl\.png/);
  assert.doesNotMatch(appTopBarSource, /Page history|>\s*Custos\s*</);
  assert.doesNotMatch(rail, /Connections & Tools/);
  assert.doesNotMatch(composer, /Boss →/);
  assert.doesNotMatch(desk, /Latest run:|onOpenTab\?\.\('automations'|onOpenTab\?\.\('connections'/);
  assert.doesNotMatch(appStatusBarSource, />Ready<|>Offline<|>System</);
  assert.match(canvasLayout, /Default Right Inspector closed across all viewports/);
  const nativeLib = fs.readFileSync(new URL('../../apps/desktop/native/src/lib.rs', import.meta.url), 'utf8');
  const themeCss = fs.readFileSync(new URL('../../apps/desktop/ui/src/styles/theme.css', import.meta.url), 'utf8');
  assert.match(nativeLib, /set_decorations\(false\)/);
  assert.match(nativeLib, /set_shadow\(true\)/);
  assert.match(appTopBarSource, /isWindowFullscreen/);
  assert.match(appTopBarSource, /w-\[46px\]/);
  assert.match(rail, /formatKeyCombo\(\{ ctrl: true/);
  assert.match(themeCss, /"Segoe UI Variable"/);
});

test('SADE cross-OS keyboard guards, OOP registry ownership, task lifecycle, and zero system-jargon leaks', () => {
  const utilsSrc = fs.readFileSync(new URL('../../apps/desktop/ui/src/lib/utils.ts', import.meta.url), 'utf8');
  const shortcutsSrc = fs.readFileSync(new URL('../../apps/desktop/ui/src/lib/shortcuts.ts', import.meta.url), 'utf8');
  const appCtxSrc = fs.readFileSync(new URL('../../apps/desktop/ui/src/context/AppContext.tsx', import.meta.url), 'utf8');
  const daemonClientSrc = fs.readFileSync(new URL('../../apps/desktop/ui/src/api/daemon_client.ts', import.meta.url), 'utf8');
  const taskDetailSrc = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/tasks/TaskDetailView.tsx', import.meta.url), 'utf8');
  const quantRouterSrc = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/workbenches/quant/router.tsx', import.meta.url), 'utf8');
  const opDockSrc = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/shell/right-sidebar/OperationalDockPanels.tsx', import.meta.url), 'utf8');
  const storageSecSrc = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/modals/settings/StorageManagementSection.tsx', import.meta.url), 'utf8');
  const skillsModalSrc = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/modals/settings/SkillsManagerSection.tsx', import.meta.url), 'utf8');

  // OS primary modifier + xterm terminal protection across all global keydown listeners
  assert.match(utilsSrc, /export function isPrimaryMod/);
  assert.match(utilsSrc, /export function isTerminalTarget/);
  for (const s of [rootLayoutSource, appCtxSrc, appWorkspaceShellSource, orcaTabbedContainerSource]) {
    assert.match(s, /isPrimaryMod\(/);
    assert.match(s, /isTerminalTarget\(/);
  }

  // Canonical Alt+1..4 order (1=Copilot, 2=Coding, 3=Research, 4=Quant) & Cmd/Ctrl+O
  assert.match(shortcutsSrc, /id:\s*'lens-copilot'[\s\S]*?key:\s*'1'/);
  assert.match(shortcutsSrc, /id:\s*'lens-engineering'[\s\S]*?key:\s*'2'/);
  assert.match(shortcutsSrc, /id:\s*'lens-research'[\s\S]*?key:\s*'3'/);
  assert.match(shortcutsSrc, /id:\s*'lens-quant'[\s\S]*?key:\s*'4'/);
  assert.match(shortcutsSrc, /id:\s*'open-project'[\s\S]*?key:\s*'O'/);
  assert.match(rootLayoutSource, /setIsOpenProjectOpen\(true\)/);

  // Shared tools (files/terminal) not blocked by domain pack ownership; emptyState comes from WorkbenchRegistry
  assert.match(resourceContentSource, /workbenchRegistry\.resolveOwnerForTab\(tabType\)/);
  assert.match(orcaTabbedContainerSource, /workbenchRegistry\.resolve\(props\.mode\)\.emptyState/);

  // Tasks update & delete + Quant auto-task & Kill-Switch + zero system jargon in user dialogs
  assert.match(daemonClientSrc, /v1\.tasks\.update/);
  assert.match(taskDetailSrc, /onDeleteTask/);
  assert.match(quantRouterSrc, /ensureQuantTask/);
  assert.match(opDockSrc, /Emergency Kill-Switch/);
  assert.doesNotMatch(storageSecSrc, /SQLite|VACUUM/);
  assert.doesNotMatch(skillsModalSrc, /Super-Bot|Loading from daemon/);
});

test('SADE 4-workbench tab isolation, preview slot replacement, and permanent project close without CWD resurrection', async () => {
  const { canonicalTabType } = helpers('components/workbenches/workbenchResources.tsx', ['canonicalTabType']);
  const { WorkbenchRegistry, workbenchRegistry, MULTI_INSTANCE_TAB_TYPES } = helpers('architecture/workbenchRegistry.ts', ['MULTI_INSTANCE_TAB_TYPES', 'WorkbenchRegistry', 'workbenchRegistry'], {
    Activity: () => null, BookOpen: () => null, FileDiff: () => null, FileText: () => null,
    FolderTree: () => null, ShieldAlert: () => null, ShieldCheck: () => null, Sparkles: () => null, Users: () => null,
  });
  void WorkbenchRegistry;

  // 1. Tasks belongs strictly to Copilot; Coding, Research, and Quant reject Tasks tabs
  assert.equal(workbenchRegistry.resolveOwnerForTab('tasks'), 'copilot');
  assert.equal(workbenchRegistry.isTabAllowed('copilot', 'tasks'), true);
  assert.equal(workbenchRegistry.isTabAllowed('engineering', 'tasks'), false);
  assert.equal(workbenchRegistry.isTabAllowed('research', 'tasks'), false);
  assert.equal(workbenchRegistry.isTabAllowed('quant', 'tasks'), false);
  assert.equal(workbenchRegistry.isTabAllowed('engineering', 'emulator'), true);
  assert.equal(workbenchRegistry.isTabAllowed('copilot', 'emulator'), false);

  // 2. sanitizeScopeTabs strips foreign Tasks/Emulator tabs and deduplicates identical Chat tabs
  const { sanitizeScopeTabs } = helpers('context/app/canvas_layout.ts', ['sanitizeScopeTabs'], {
    canonicalTabType, workbenchRegistry, MULTI_INSTANCE_TAB_TYPES,
  });
  const dirtyCodingScope = sanitizeScopeTabs(
    JSON.stringify(['Custos', 'engineering', 'ws-1']),
    [
      { id: 'c1', type: 'conversation', title: 'Chat', url: 'custos://chat' },
      { id: 'c2', type: 'conversation', title: 'Chat', url: 'custos://chat' },
      { id: 't1', type: 'tasks', title: 'Tasks', url: 'custos://resource/tasks' },
      { id: 'sh', type: 'terminal', title: 'Terminal', url: 'custos://terminal/1' },
    ],
    't1',
  );
  assert.deepEqual(Array.from(dirtyCodingScope.tabs, t => t.id), ['c1', 'sh']);
  assert.equal(dirtyCodingScope.activeTabId, 'c1');

  const copilotScope = sanitizeScopeTabs(
    JSON.stringify(['Workspace', 'copilot', '']),
    [
      { id: 'c1', type: 'conversation', title: 'Chat', url: 'custos://chat' },
      { id: 't1', type: 'tasks', title: 'Tasks', url: 'custos://resource/tasks' },
      { id: 'em', type: 'emulator', title: 'Phone Simulator', url: 'custos://emulator/1' },
    ],
    't1',
  );
  assert.deepEqual(Array.from(copilotScope.tabs, t => t.id), ['c1', 't1']);
  assert.equal(copilotScope.activeTabId, 't1');

  // 3. initWorkspace never probes '.'/'..' or resurrects removed projects on reload
  let probes = 0, creations = 0;
  const initEmpty = namedHandler(workspacesPath, 'initWorkspace', {
    cancelled: false, seq: 1, detectionSeqRef: { current: 1 },
    localStorage: { getItem: () => null, removeItem: () => {} },
    daemonClient: { detectWorkspace: async () => { probes++; return { is_git: true }; }, createWorkspace: async () => { creations++; } },
    setActiveDetection: () => {}, setCurrentProject: () => {}, onProjectRegistered: () => {},
  });
  await initEmpty();
  assert.equal(probes, 0);
  assert.equal(creations, 0);

  const initRemoved = namedHandler(workspacesPath, 'initWorkspace', {
    cancelled: false, seq: 1, detectionSeqRef: { current: 1 },
    localStorage: {
      getItem: (k) => k === 'custos_current_project_path' ? '/Users/mac/Project/RepoA'
        : k === 'custos.removed_project_paths.v1' ? JSON.stringify(['/Users/mac/Project/RepoA']) : null,
      removeItem: () => {},
    },
    daemonClient: { detectWorkspace: async () => { probes++; return { is_git: true }; }, createWorkspace: async () => { creations++; } },
    setActiveDetection: () => {}, setCurrentProject: () => {}, onProjectRegistered: () => {},
  });
  await initRemoved();
  assert.equal(probes, 0);
  assert.equal(creations, 0);

  // 4. CodingWelcomeStage when no folder is open + single-slot isPreview file/diff replacement
  const routerSrc = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/shell/useWorkspaceTabRouter.ts', import.meta.url), 'utf8');
  const welcomeSrc = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/workbenches/coding/CodingWelcomeStage.tsx', import.meta.url), 'utf8');
  assert.match(appWorkspaceShellSource, /<CodingWelcomeStage/);
  assert.match(welcomeSrc, /No Project Open/);
  assert.match(routerSrc, /existingPreview/);
  assert.match(routerSrc, /isPreview:\s*true/);
});

test('SADE 4-workbench pruned tab menus and polished surviving tab interactions', () => {
  const { WorkbenchRegistry, workbenchRegistry, MULTI_INSTANCE_TAB_TYPES } = helpers('architecture/workbenchRegistry.ts', ['MULTI_INSTANCE_TAB_TYPES', 'WorkbenchRegistry', 'workbenchRegistry'], {
    Activity: () => null, BookOpen: () => null, FileDiff: () => null, FileText: () => null,
    FolderTree: () => null, ShieldAlert: () => null, ShieldCheck: () => null, Sparkles: () => null, Users: () => null,
  });
  void WorkbenchRegistry;
  const copilot = workbenchRegistry.resolve('copilot');
  const coding = workbenchRegistry.resolve('engineering');
  const research = workbenchRegistry.resolve('research');
  const quant = workbenchRegistry.resolve('quant');

  assert.deepEqual(Array.from(copilot.primaryTabTypes), ['conversation', 'tasks', 'notes', 'drafts']);
  assert.deepEqual(Array.from(copilot.toolTabTypes), ['outbox', 'automations']);
  assert.deepEqual(Array.from(coding.primaryTabTypes), ['conversation', 'terminal', 'files', 'browser']);
  assert.deepEqual(Array.from(coding.toolTabTypes), ['emulator', 'notes']);
  assert.deepEqual(Array.from(research.primaryTabTypes), ['conversation', 'lab', 'literature', 'findings', 'synthesis']);
  assert.deepEqual(Array.from(research.toolTabTypes), ['artifacts', 'terminal', 'files', 'notes']);
  assert.deepEqual(Array.from(quant.primaryTabTypes), ['conversation', 'alpha', 'tearsheet', 'risk_audit', 'execution']);
  assert.deepEqual(Array.from(quant.toolTabTypes), ['terminal', 'files', 'notes']);

  const readUi = (rel) => fs.readFileSync(new URL(`../../apps/desktop/ui/src/${rel}`, import.meta.url), 'utf8');
  assert.match(readUi('components/workbenches/coding/TerminalWorkbenchPane.tsx'), /autoStartedWsRef/);
  assert.match(readUi('components/workbenches/coding/FilesChangesPane/EmptyCanvasView.tsx'), /Search files by name or path/);
  assert.match(readUi('components/workbenches/coding/router.tsx'), /onFileSelected=/);
  assert.match(readUi('components/workbenches/research/LabPane.tsx'), /toolbarNavigation=/);
  assert.doesNotMatch(readUi('components/workbenches/quant/TearsheetPane.tsx'), /Bind this Quant view to a Task/);
  assert.match(readUi('components/workbenches/quant/RiskAuditPane.tsx'), /Open Execution/);
  assert.doesNotMatch(readUi('components/workbenches/assistant/router.tsx'), /sessionId=\{tab\.sessionId\}/);
  assert.doesNotMatch(readUi('components/workbenches/shared/MobileSimulatorWorkbenchPane.tsx'), /Open Custos Desktop to experience native mobile webview/);
});

test('Synchronized 4-zone Studio panels with strict single-owner anti-duplication invariants', () => {
  const { WorkbenchRegistry, workbenchRegistry, MULTI_INSTANCE_TAB_TYPES } = helpers('architecture/workbenchRegistry.ts', ['MULTI_INSTANCE_TAB_TYPES', 'WorkbenchRegistry', 'workbenchRegistry'], {
    Activity: () => null, BookOpen: () => null, FileDiff: () => null, FileText: () => null,
    FolderTree: () => null, ShieldAlert: () => null, ShieldCheck: () => null, Sparkles: () => null, Users: () => null,
  });
  void WorkbenchRegistry;
  assert.deepEqual(
    Array.from(workbenchRegistry.getInspectorTabs('engineering'), (t) => t.id),
    ['changes', 'files', 'checks']
  );

  // Center-stage DownSidebar in Studio + Cmd/Ctrl+B & Cmd+Alt+B panel shortcuts
  assert.match(appWorkspaceShellSource, /<DownSidebar \/>/);
  assert.match(rootLayoutSource, /!isStudioRoute && <DownSidebar \/>/);
  assert.match(rootLayoutSource, /toggleSidebar\(\)/);

  // Anti-duplication: AppTopBar owns the 3 panel toggles; StatusBar owns Ports preview; DownSidebar owns Run Logs only
  assert.doesNotMatch(downSidebarSource, /listSupervisionRuns|recentRuns|Recent Runs/);
  assert.match(downSidebarSource, /listSupervisionLogs\(\{ run_id: target\.runId, workspace_id: target\.workspaceId, limit: 300 \}/);
  assert.match(downSidebarSource, /getRunWaterfall\(target\.runId, target\.workspaceId/);
  assert.doesNotMatch(downSidebarSource, /listeningPorts|onOpenTab\('terminal'|onOpenTab\('browser'/);
  assert.doesNotMatch(appStatusBarSource, /GitBranch|openInspectorTab\('changes'\)|<span>Logs<\/span>/);
  assert.match(resourceUsagePopoverSource, /onPreviewPort/);

  // RightSidebar pill tabs, zero duplicate PanelRightClose under AppTopBar, inline tree & Quant live_risk fallback
  assert.match(rightSidebarSource, /requestedInspectorTab/);
  assert.doesNotMatch(rightSidebarSource, /PanelRightClose|Hide Right Sidebar/);
  assert.match(codingDockPanelSource, /toggleInlineDir/);
  assert.match(rightDockPanelsSource, /tabId === 'live_risk'/);
  const researchDockSrc = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/shell/right-sidebar/ResearchDockPanel.tsx', import.meta.url), 'utf8');
  const opDockSrc = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/shell/right-sidebar/OperationalDockPanels.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(researchDockSrc, /Open Literature|Open Lab|splitAction=/);
  assert.doesNotMatch(opDockSrc, /Open Execution|splitAction=/);
});

test('Human-Agent protocol clarity, live Agent surface sync, unblocked Quant backtest, and single-header Research Lab', () => {
  const readUi = (rel) => fs.readFileSync(new URL(`../../apps/desktop/ui/src/${rel}`, import.meta.url), 'utf8');
  const guideSrc = readUi('components/common/HumanAgentGuide.tsx');
  assert.match(guideSrc, /export function useAgentSurfaceSync/);
  assert.match(guideSrc, /You \(Human\)/);
  assert.match(guideSrc, /Agent \(Live Sync\)/);

  // Quant 4-step clarity + unblocked backtest button
  const alphaSrc = readUi('components/workbenches/quant/AlphaStudioPane.tsx');
  assert.doesNotMatch(alphaSrc, /disabled=\{runningBacktest \|\| !taskId\}/);
  assert.match(alphaSrc, /Quant · Step 1 of 4/);
  assert.match(readUi('components/workbenches/quant/TearsheetPane.tsx'), /Quant · Step 2 of 4/);
  assert.match(readUi('components/workbenches/quant/RiskAuditPane.tsx'), /Quant · Step 3 of 4/);
  assert.match(readUi('components/workbenches/quant/ExecutionPane/ExecutionView.tsx'), /Step 4 · Paper Execution Desk/);

  // Research single-header Lab + Record Method + live sync across Research & Copilot panes
  const labSrc = readUi('components/workbenches/research/LabPane.tsx');
  assert.doesNotMatch(labSrc, /flex h-9 shrink-0 items-center justify-between/);
  assert.match(readUi('components/workbenches/research/RunsLedgerPane.tsx'), /HumanAgentGuide/);
  assert.match(readUi('components/workbenches/research/ResearchMethodsPane.tsx'), /saveResearchRecipe/);
  assert.match(readUi('components/workbenches/research/LiteraturePane.tsx'), /useAgentSurfaceSync/);
  assert.match(readUi('components/workbenches/research/FindingsPane.tsx'), /useAgentSurfaceSync/);
  assert.match(readUi('components/workbenches/research/ArtifactsWorkbenchPane.tsx'), /useAgentSurfaceSync/);
  assert.match(readUi('components/workbenches/assistant/DraftsPane.tsx'), /Copilot · Step 1/);
  assert.match(readUi('components/workbenches/assistant/OutboxPane.tsx'), /Copilot · Step 2 · Outbound Security Gate/);
  assert.match(readUi('components/workbenches/assistant/AutomationsPane.tsx'), /Copilot · Background Routines/);
});

test('Audit regressions: WebPreviewViewer opaque sandbox, Coding evidence routing, and Notes session-switch draft flush', async () => {
  // (a) WebPreviewViewer never grants allow-same-origin or opens privileged blob URLs, and injects strict CSP
  const webPreviewSrc = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/viewer/WebPreviewViewer.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(webPreviewSrc, /allow-same-origin/);
  assert.doesNotMatch(webPreviewSrc, /createObjectURL/);
  assert.match(webPreviewSrc, /sandbox="allow-scripts"/);
  assert.match(webPreviewSrc, /Content-Security-Policy/);

  // (b) 'evidence' stays canonical 'evidence' and routes to Coding/Engineering instead of Research
  const { canonicalTabType } = helpers('components/workbenches/workbenchResources.tsx', ['canonicalTabType']);
  const { WorkbenchRegistry, workbenchRegistry, MULTI_INSTANCE_TAB_TYPES } = helpers('architecture/workbenchRegistry.ts', ['MULTI_INSTANCE_TAB_TYPES', 'WorkbenchRegistry', 'workbenchRegistry'], {
    Activity: () => null, BookOpen: () => null, FileDiff: () => null, FileText: () => null,
    FolderTree: () => null, ShieldAlert: () => null, ShieldCheck: () => null, Sparkles: () => null, Users: () => null,
  });
  void WorkbenchRegistry;
  const mockIcon = () => null;
  const { getWorkbenchForTabType } = helpers(
    'components/workbenches/registry.tsx',
    ['engineeringContribution', 'researchContribution', 'copilotContribution', 'quantContribution', 'BUILTIN_CONTRIBUTIONS', 'getWorkbenchForTabType'],
    { Code2: mockIcon, FlaskConical: mockIcon, Bot: mockIcon, Sparkles: mockIcon, TrendingUp: mockIcon, Download: mockIcon, AlertCircle: mockIcon }
  );
  assert.equal(canonicalTabType('evidence'), 'evidence');
  assert.equal(workbenchRegistry.resolveOwnerForTab('evidence'), 'engineering');
  assert.equal(getWorkbenchForTabType('evidence'), 'coding');

  // (c) NotesWorkbenchPane flushes dirty draft to noteDrafts and daemonClient.saveNote when sessionId changes
  const savedPayloads = [];
  const drafts = new Map();
  const prevSessionIdRef = { current: 'session-old' };
  const newNoteId = { current: 'draft-uuid-1' };
  const latestStateRef = {
    current: {
      title: 'Unsaved Hypothesis',
      content: 'Important findings typed before session switch',
      tagsInput: 'alpha, audit',
      selectedNoteId: null,
      isDirty: true,
      sessionId: 'session-old',
    },
  };
  let clearedDirty = null;
  const switchSession = namedHandler(notesPath, 'handleSessionSwitch', {
    prevSessionIdRef,
    latestStateRef,
    newNoteId,
    noteDrafts: drafts,
    autoSaveTimerRef: { current: null },
    crypto: { randomUUID: () => 'fallback-uuid' },
    daemonClient: {
      saveNote: async (params) => {
        savedPayloads.push(params);
        return { id: params.id, title: params.title, version: 1 };
      },
    },
    fetchNotes: async () => {},
    setSelectedNoteId: () => {},
    setTitle: () => {},
    setContent: () => {},
    setTagsInput: () => {},
    setIsDirty: (v) => { clearedDirty = v; },
    setShowHistory: () => {},
  });
  switchSession('session-new');
  assert.equal(prevSessionIdRef.current, 'session-new');
  assert.equal(clearedDirty, false);
  assert.deepEqual(plain(drafts.get('new:session-old')), {
    id: 'draft-uuid-1',
    title: 'Unsaved Hypothesis',
    content: 'Important findings typed before session switch',
    tagsInput: 'alpha, audit',
  });
  assert.equal(savedPayloads.length, 1);
  assert.deepEqual(plain(savedPayloads[0]), {
    id: 'draft-uuid-1',
    session_id: 'session-old',
    title: 'Unsaved Hypothesis',
    content: 'Important findings typed before session switch',
    tags: ['alpha', 'audit'],
  });
});

test('ActionIcon SVG attribute hygiene, AppContext HMR boundary, worktree path filter, and manifest parity', () => {
  const readRepo = (rel) => fs.readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');
  assert.doesNotMatch(actionIconSource, /<Icon[^>]*\bactive=\{/);

  const chromeIconsSrc = readRepo('apps/desktop/ui/src/components/common/ChromeIcons.tsx');
  assert.match(chromeIconsSrc, /export const PanelBottomOpenIcon/);
  assert.match(chromeIconsSrc, /export const PanelBottomClosedIcon/);
  assert.match(chromeIconsSrc, /export const PanelRightOpenIcon/);
  assert.match(chromeIconsSrc, /export const PanelRightClosedIcon/);

  const appContextSrc = readRepo('apps/desktop/ui/src/context/AppContext.tsx');
  assert.doesNotMatch(appContextSrc, /getDefaultTabForMode/);
  assert.doesNotMatch(appContextSrc, /defaultProbeBaseUrl/);

  const ghSetupSrc = readRepo('apps/desktop/ui/src/components/modals/setup/GitHubSetupPane.tsx');
  assert.match(ghSetupSrc, /\.custos-worktrees/);
  assert.match(ghSetupSrc, /\\\.custos\[\\\\\/\]worktrees\[\\\\\/\]/);

  const mockIcon = () => null;
  const { engineeringContribution, copilotContribution } = helpers(
    'components/workbenches/registry.tsx',
    ['engineeringContribution', 'copilotContribution'],
    { Code2: mockIcon, FlaskConical: mockIcon, Bot: mockIcon, Sparkles: mockIcon, TrendingUp: mockIcon, Download: mockIcon, AlertCircle: mockIcon }
  );
  const codingManifest = JSON.parse(readRepo('workbenches/coding/manifest/manifest.json'));
  const assistantManifest = JSON.parse(readRepo('workbenches/assistant/manifest/manifest.json'));

  for (const ghost of ['worktrees', 'activity', 'dag']) {
    assert.ok(!engineeringContribution.supportedTabTypes.includes(ghost));
    assert.ok(!engineeringContribution.panes.some((p) => p.id === ghost));
    assert.ok(!codingManifest.contributions.supported_tab_types.includes(ghost));
    assert.ok(!codingManifest.contributions.panes.some((p) => p.id === ghost));
  }
  assert.ok(!copilotContribution.supportedTabTypes.includes('connections'));
  assert.ok(!copilotContribution.panes.some((p) => p.id === 'connections'));
  assert.deepEqual(assistantManifest.contributions.supported_tab_types, ['drafts', 'outbox', 'automations']);
});

test('Product completeness: Coding search/CRUD, editor find/indent, Outbox 1-click resume, Boss merge, DOI/CSV ingest, MCP catalog, and Mobile QR LAN toggle', () => {
  const readRepo = (rel) => fs.readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');

  const codingCrudSrc = readRepo('apps/desktop/ui/src/components/shell/right-sidebar/CodingFileSearchAndCrud.tsx');
  assert.match(codingCrudSrc, /searchWorkspaceFiles/);
  assert.match(codingCrudSrc, /createWorkspaceDirectory/);
  assert.match(codingCrudSrc, /renameWorkspaceFile/);
  assert.match(codingCrudSrc, /deleteWorkspaceFile/);

  const codeViewerSrc = readRepo('apps/desktop/ui/src/components/viewer/CodeTextViewer.tsx');
  assert.match(codeViewerSrc, /scrollTop/);
  assert.match(codeViewerSrc, /Ln\s*\{/);

  const outboxSrc = readRepo('apps/desktop/ui/src/components/workbenches/assistant/OutboxPane.tsx');
  assert.match(outboxSrc, /Approve &(?:amp;)? Execute/);
  assert.match(outboxSrc, /resumed_run_id/);

  const botRowSrc = readRepo('apps/desktop/ui/src/components/workbenches/bots/BotDelegationRow.tsx');
  assert.match(botRowSrc, /Inspect Diff/);
  assert.match(botRowSrc, /Merge Branch/);
  assert.match(botRowSrc, /integrateCandidate/);

  const researchClientSrc = readRepo('apps/desktop/ui/src/api/workbenches/research_client.ts');
  const litSrc = readRepo('apps/desktop/ui/src/components/workbenches/research/LiteraturePane.tsx');
  assert.match(researchClientSrc, /v1\.research\.sources\.lookup/);
  assert.match(litSrc, /lookupResearchSource/);
  assert.match(litSrc, /Import File/);

  const quantClientSrc = readRepo('apps/desktop/ui/src/api/workbenches/quant_client.ts');
  const alphaSrc = readRepo('apps/desktop/ui/src/components/workbenches/quant/AlphaStudioPane.tsx');
  assert.match(quantClientSrc, /v1\.quant\.market\.fetch_public/);
  assert.match(alphaSrc, /fetchPublicMarketBars/);
  assert.match(alphaSrc, /Import CSV/);

  const mcpSrc = readRepo('apps/desktop/ui/src/components/modals/settings/McpServersPane.tsx');
  assert.match(mcpSrc, /@modelcontextprotocol\/server-filesystem/);
  assert.match(mcpSrc, /mcp-server-fetch/);
  assert.match(mcpSrc, /listMcpServers/);
  assert.match(mcpSrc, /deleteMcpServer/);

  const remoteClientSrc = readRepo('apps/desktop/ui/src/api/workbenches/remote_client.ts');
  const pairingSrc = readRepo('apps/desktop/ui/src/components/modals/settings/MobilePairingPane.tsx');
  assert.match(remoteClientSrc, /v1\.pairing\.lan\.status/);
  assert.match(remoteClientSrc, /v1\.pairing\.lan\.toggle/);
  assert.match(pairingSrc, /getMobilePairingLanStatus/);
  assert.match(pairingSrc, /toggleMobilePairingLan/);
  assert.match(pairingSrc, /qr_svg/);

  // 100% UI facade encapsulation: zero raw daemonClient.request calls inside src/components/
  const componentsRoot = fileURLToPath(new URL('../../apps/desktop/ui/src/components', import.meta.url));
  const rawRequestViolations = [];
  const walkComponents = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walkComponents(fullPath);
      } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
        const text = fs.readFileSync(fullPath, 'utf8');
        if (/daemonClient\s*\.\s*request\s*[<(]/.test(text)) {
          rawRequestViolations.push(path.relative(componentsRoot, fullPath));
        }
      }
    }
  };
  walkComponents(componentsRoot);
  assert.deepEqual(rawRequestViolations, []);

  // Declarative transport method classification parity with Rust MethodSpec
  const transport = helpers('api/transport.ts', [
    'READ_EXACT_METHODS',
    'READ_SUFFIXES',
    'RETRY_SAFE_SUFFIXES',
    'isReadMethod',
  ]);
  assert.equal(transport.isReadMethod('v1.workspace.files.search'), true);
  assert.equal(transport.isReadMethod('v1.research.sources.lookup'), true);
  assert.equal(transport.isReadMethod('v1.pairing.lan.status'), true);
  assert.equal(transport.isReadMethod('v1.terminal.write'), true);
  assert.equal(transport.isReadMethod('v1.terminal.resize'), true);
  assert.equal(transport.isReadMethod('v1.quant.market.fetch_public'), false);
  assert.equal(transport.isReadMethod('v1.workspace.files.delete'), false);
  assert.equal(transport.isReadMethod('v1.pairing.lan.toggle'), false);
});

test('Zero-polling event-driven UI, 100% lazy bundles, lean highlight.js, Storage Quotas & Multi-Agent Command Canvas', () => {
  const readRepo = (rel) => fs.readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');

  // 1. Transport classification parity for governance snapshot, blackboard, storage quota, and batch resolve
  const transport = helpers('api/transport.ts', [
    'READ_EXACT_METHODS',
    'READ_SUFFIXES',
    'RETRY_SAFE_SUFFIXES',
    'isReadMethod',
    'isRetrySafeMethod',
  ]);
  for (const readMethod of ['v1.governance.snapshot', 'v1.blackboard.artifacts.list', 'v1.system.storage.quota.get']) {
    assert.equal(transport.isReadMethod(readMethod), true, `${readMethod} must classify as Read`);
    assert.equal(transport.isRetrySafeMethod(readMethod), true, `${readMethod} must classify as RetrySafe`);
  }
  for (const mutMethod of ['v1.personas.items.batch_resolve', 'v1.blackboard.artifacts.publish', 'v1.system.storage.quota.set']) {
    assert.equal(transport.isReadMethod(mutMethod), false, `${mutMethod} must classify as Mutation`);
    assert.equal(transport.isRetrySafeMethod(mutMethod), false, `${mutMethod} must not classify as RetrySafe read`);
  }

  // 2. GovernanceContext single-RPC snapshot & zero 10-RPC Promise.allSettled fan-out + zero-polling status/terminal/browser
  const govSrc = readRepo('apps/desktop/ui/src/context/GovernanceContext.tsx');
  assert.match(govSrc, /daemonClient\.shared\.getGovernanceSnapshot\(\)/);
  assert.doesNotMatch(govSrc, /Promise\.allSettled/);
  assert.match(govSrc, /hasLoadedOnceRef/);
  assert.match(govSrc, /180_000/);
  assert.match(govSrc, /'blackboard_updated'/);

  const statusSrc = readRepo('apps/desktop/ui/src/components/shell/AppStatusBar.tsx');
  assert.match(statusSrc, /120_000/);
  assert.match(statusSrc, /getProviderUsage\(false,\s*false\)/);
  assert.match(statusSrc, /getProviderUsage\(true,\s*forceRefresh\)/);
  assert.match(statusSrc, /fetchProviderQuotas\(false\)/);
  assert.match(statusSrc, /onRefresh=\{\(\) => fetchProviderQuotas\(true\)\}/);
  assert.doesNotMatch(statusSrc, /},\s*60000\)/);

  const xtermSrc = readRepo('apps/desktop/ui/src/components/common/XTerminalView.tsx');
  assert.match(xtermSrc, /!visibleRef\.current \|\| document\.hidden/);
  assert.match(xtermSrc, /visibilitychange/);

  const nativeBrowserSrc = readRepo('apps/desktop/ui/src/hooks/useNativeBrowser.ts');
  assert.doesNotMatch(nativeBrowserSrc, /MutationObserver/);
  assert.match(nativeBrowserSrc, /ResizeObserver/);

  // 3. True React.lazy bundles on secondary routes, all 9 global modals, and right/left dock panels + lean highlight.js/lib/core
  const appSrc = readRepo('apps/desktop/ui/src/App.tsx');
  assert.match(appSrc, /const BotsRoomPage = React\.lazy/);
  assert.match(appSrc, /const DashboardPage = React\.lazy/);
  assert.match(appSrc, /<React\.Suspense/);

  const layoutSrc = readRepo('apps/desktop/ui/src/app/layout.tsx');
  for (const modalName of [
    'SettingsModal',
    'SetupHubModal',
    'NewSessionModal',
    'OpenProjectModal',
    'HelpModal',
    'GitHubAuthModal',
  ]) {
    assert.match(layoutSrc, new RegExp(`const ${modalName} = React\\.lazy`), `${modalName} must be lazy-loaded`);
  }
  assert.doesNotMatch(layoutSrc, /WorkbenchLibraryModal/, 'WorkbenchLibraryModal slide must remain removed');

  const dockSrc = readRepo('apps/desktop/ui/src/components/shell/RightSidebarDockPanels.tsx');
  for (const panelName of ['CodingDockPanel', 'ResearchDockPanel', 'OperationalDockPanels', 'BotScopeMemoryPanel']) {
    assert.match(dockSrc, new RegExp(`const ${panelName} = React\\.lazy`), `${panelName} must be lazy-loaded`);
  }
  assert.match(readRepo('apps/desktop/ui/src/components/shell/AppWorkspaceShell.tsx'), /const CodingWelcomeStage = React\.lazy/);
  assert.match(readRepo('apps/desktop/ui/src/components/shell/WorkspaceSidebar.tsx'), /const EngineeringWorkspaceTree = React\.lazy/);

  const hljsSrc = readRepo('apps/desktop/ui/src/components/chat/HighlightedCodeBlock.tsx');
  assert.match(hljsSrc, /highlight\.js\/lib\/core/);
  assert.doesNotMatch(hljsSrc, /from 'highlight\.js'/);
  assert.doesNotMatch(readRepo('apps/desktop/ui/src/components/chat/artifacts/ArtifactCodeAndDiffView.tsx'), /from 'highlight\.js'/);

  // 4. Storage Quota & Auto-Hibernation controls in StorageManagementSection.tsx
  const storageSrc = readRepo('apps/desktop/ui/src/components/modals/settings/StorageManagementSection.tsx');
  assert.match(storageSrc, /getStorageQuotaPolicy/);
  assert.match(storageSrc, /setStorageQuotaPolicy/);
  assert.match(storageSrc, /Resource Budgets &(?:amp;)? Auto-Hibernation/);
  assert.match(storageSrc, /Clean Worktree Auto-Prune TTL/);
  assert.match(storageSrc, /Idle Agent \/ Kernel Hibernation TTL/);

  // 5. BlackboardAndWorktreeMatrix, Dual-Ledger BossIntelligenceStrip, and Batch HITL BotApprovalDock
  const matrixSrc = readRepo('apps/desktop/ui/src/components/workbenches/bots/BlackboardAndWorktreeMatrix.tsx');
  assert.ok(matrixSrc.split('\n').length <= 425, 'BlackboardAndWorktreeMatrix.tsx must stay compact');
  assert.match(matrixSrc, /listBlackboardArtifacts/);
  assert.match(matrixSrc, /publishBlackboardArtifact/);
  assert.match(matrixSrc, /compareCandidates/);
  assert.match(matrixSrc, /integrateCandidate/);
  assert.match(matrixSrc, /Merge Winner/);

  const { TOPOLOGY_LABELS, formatTopologyLabel } = helpers(
    'components/workbenches/bots/BossIntelligenceStrip.tsx',
    ['TOPOLOGY_LABELS', 'formatTopologyLabel'],
  );
  assert.equal(TOPOLOGY_LABELS.t0_direct, 'T0: Direct');
  assert.equal(formatTopologyLabel('t1_single_worker'), 'T1: Single Worker');
  assert.equal(formatTopologyLabel('t2_staged_pipeline'), 'T2: Staged Pipeline');
  assert.equal(formatTopologyLabel('t3_read_fan_out'), 'T3: Parallel Read Fan-Out');
  assert.equal(formatTopologyLabel('t4_worktree'), 'T4: Isolated Worktree Race');
  assert.equal(formatTopologyLabel('t5_lead_worker'), 'T5: Lead + Workers');
  assert.equal(formatTopologyLabel('t6_repair_loop'), 'T6: Coder-Reviewer Repair Loop');

  const botMsgSrc = readRepo('apps/desktop/ui/src/components/workbenches/bots/BotMessageList.tsx');
  assert.match(botMsgSrc, /Boolean\(turnExplain\) \|\| Boolean\(turnDualLedger\) \|\| persistedProofs\.length > 0/);
  assert.match(botMsgSrc, /Boolean\(streamExplain\) \|\| Boolean\(liveDualLedger\) \|\| liveProofs\.length > 0/);

  const approvalSrc = readRepo('apps/desktop/ui/src/components/workbenches/bots/BotApprovalDock.tsx');
  assert.match(approvalSrc, /batchResolvePersonaItems/);
  assert.match(approvalSrc, /Batch Resolve &(?:amp;)? Resume/);

  // 6. Zero raw daemonClient.request calls anywhere under apps/desktop/ui/src/components/
  const componentsDir = fileURLToPath(new URL('../../apps/desktop/ui/src/components', import.meta.url));
  const violations = [];
  const scanDir = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) scanDir(full);
      else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
        const txt = fs.readFileSync(full, 'utf8');
        if (/daemonClient\s*\.\s*request\s*[<(]/.test(txt)) {
          violations.push(path.relative(componentsDir, full));
        }
      }
    }
  };
  scanDir(componentsDir);
  assert.deepEqual(violations, []);
});

test('SSE-driven zero-idle-poll XTerminalView, math-gated lazy KaTeX, WorkbenchTopicOnboardingCard & facade encapsulation', () => {
  const readRepo = (rel) => fs.readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');

  // 1. Event-driven zero-idle-poll XTerminalView + terminal_output_ready SSE contract
  const globalEventsSrc = readRepo('apps/desktop/ui/src/api/global_events.ts');
  assert.match(globalEventsSrc, /type:\s*'terminal_output_ready'/);
  const xtermSrc = readRepo('apps/desktop/ui/src/components/common/XTerminalView.tsx');
  assert.match(xtermSrc, /daemonClient\.subscribeGlobalEvents/);
  assert.match(xtermSrc, /'terminal_output_ready'/);
  assert.match(xtermSrc, /5_000/);
  assert.match(xtermSrc, /\b16\b/);
  assert.match(xtermSrc, /\b25\b/);
  assert.doesNotMatch(xtermSrc, /:\s*80\b|,\s*80\)/);

  // 2. Math-gated lazy KaTeX: ConversationMarkdown avoids static katex/remark-math/rehype-katex
  const convMdSrc = readRepo('apps/desktop/ui/src/components/chat/ConversationMarkdown.tsx');
  assert.match(convMdSrc, /export function hasLatexMathSyntax/);
  assert.match(convMdSrc, /React\.lazy\(\(\)\s*=>\s*import\('\.\/MathMarkdownView'\)\)/);
  assert.match(convMdSrc, /<React\.Suspense/);
  assert.doesNotMatch(convMdSrc, /katex\.min\.css|remark-math|rehype-katex/);

  const mathMdSrc = readRepo('apps/desktop/ui/src/components/chat/MathMarkdownView.tsx');
  assert.match(mathMdSrc, /import 'katex\/dist\/katex\.min\.css'/);
  assert.match(mathMdSrc, /remarkPlugins=\{\[remarkGfm,\s*remarkMath,\s*remarkNormalizeChatMath/);
  assert.match(mathMdSrc, /rehypeKatex/);
  assert.match(mathMdSrc, /MARKDOWN_COMPONENTS/);

  const { hasLatexMathSyntax } = helpers('components/chat/ConversationMarkdown.tsx', [
    'LATEX_MATH_PATTERN',
    'hasLatexMathSyntax',
  ]);
  assert.equal(hasLatexMathSyntax(''), false);
  assert.equal(hasLatexMathSyntax('Plain markdown with `code` and **bold** text.'), false);
  assert.equal(hasLatexMathSyntax('Total cost is $100 per month.'), false);
  assert.equal(hasLatexMathSyntax('Escaped prices \\$10 and \\$20 stay GFM-only.'), false);
  assert.equal(hasLatexMathSyntax('Inline math $x + y = z$ triggers KaTeX.'), true);
  assert.equal(hasLatexMathSyntax('Single symbol $x$ triggers KaTeX.'), true);
  assert.equal(hasLatexMathSyntax('Display block:\n$$\n\\int_0^1 x^2 dx\n$$'), true);
  assert.equal(hasLatexMathSyntax('Bracket display \\[a^2 + b^2 = c^2\\]'), true);
  assert.equal(hasLatexMathSyntax('Paren inline \\(f(x) = x^2\\)'), true);

  // 3. First-launch WorkbenchTopicOnboardingCard mounted in SetupHubModal (Workbenches tab)
  const setupHubSrc = readRepo('apps/desktop/ui/src/components/modals/setup/SetupHubModal.tsx');
  assert.match(setupHubSrc, /WorkbenchTopicOnboardingCard/);
  const onboardingSrc = readRepo('apps/desktop/ui/src/components/modals/setup/WorkbenchTopicOnboardingCard.tsx');
  assert.match(onboardingSrc, /activateWorkbench|daemonClient\.enablePackage/);
  assert.match(onboardingSrc, /daemonClient\.disablePackage/);
  assert.match(onboardingSrc, /activateWorkbench|daemonClient\.installPackage/);
  assert.match(onboardingSrc, /Minimal \(Copilot Only\)/);
  assert.match(onboardingSrc, /Developer \(Copilot \+ Coding\)/);
  assert.match(onboardingSrc, /Full Suite \(All 4 Topics\)/);
  assert.match(onboardingSrc, /state === 'disabled'[\s\S]*?>\s*Off\s*</);

  // 4. Zero daemonClient.request( or .request< calls anywhere under apps/desktop/ui/src/components/
  const componentsDir = fileURLToPath(new URL('../../apps/desktop/ui/src/components', import.meta.url));
  const violations = [];
  const scanComponents = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) scanComponents(full);
      else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
        const txt = fs.readFileSync(full, 'utf8');
        if (/daemonClient\s*\.\s*request\s*[<(]|\.request\s*</.test(txt)) {
          violations.push(path.relative(componentsDir, full));
        }
      }
    }
  };
  scanComponents(componentsDir);
  assert.deepEqual(violations, []);
});

test('Zero-footprint workbench UI gates: math-gated MarkdownViewer, uninstall/purge controls, and Base-only inventory state', () => {
  const readRepo = (rel) =>
    fs.readFileSync(fileURLToPath(new URL(`../../${rel}`, import.meta.url)), 'utf8');
  const mdViewerSrc = readRepo('apps/desktop/ui/src/components/viewer/MarkdownViewer.tsx');
  assert.doesNotMatch(mdViewerSrc, /import\s+['"]katex\/dist\/katex\.min\.css['"]/);
  assert.doesNotMatch(mdViewerSrc, /import\s+rehypeKatex\s+from\s+['"]rehype-katex['"]/);
  assert.match(mdViewerSrc, /hasLatexMathSyntax/);
  assert.match(mdViewerSrc, /React\.lazy\(\(\)\s*=>\s*import\(['"]@\/components\/chat\/MathMarkdownView['"]\)\)/);

  const topBarSrc = readRepo('apps/desktop/ui/src/components/shell/AppTopBar.tsx');
  assert.match(topBarSrc, /BUILTIN_CONTRIBUTIONS\.map/);
  assert.doesNotMatch(topBarSrc, /aria-label="Workbench Library"/);

  const registrySrc = readRepo('apps/desktop/ui/src/components/workbenches/registry.tsx');
  assert.match(registrySrc, /Download \$\{displayName\}/);
  assert.match(registrySrc, /Enable \$\{displayName\}/);
  assert.doesNotMatch(registrySrc, /Open Workbench Library/);

  const storageSecSrc = readRepo('apps/desktop/ui/src/components/modals/settings/StorageManagementSection.tsx');
  assert.match(storageSecSrc, /WorkbenchStoragePanel/);
  const wbStoragePanelSrc = readRepo('apps/desktop/ui/src/components/modals/settings/WorkbenchStoragePanel.tsx');
  assert.match(wbStoragePanelSrc, /uninstallPackage/);
  assert.match(wbStoragePanelSrc, /hibernateCluster/);
  assert.match(wbStoragePanelSrc, /clearWorkbenchRebuildableIndexes/);
  assert.match(wbStoragePanelSrc, /Purge DB/);

  const daemonClientSrc = readRepo('apps/desktop/ui/src/api/daemon_client.ts');
  assert.match(daemonClientSrc, /uninstallPackage\s*=.*packages\.uninstall/s);

  // Installed vs not-installed interaction safety: zero silent auto-enable & zero silent boomerangs
  const appCtxSrc = readRepo('apps/desktop/ui/src/context/AppContext.tsx');
  assert.match(appCtxSrc, /ev\.type === 'domain_data_updated' && ev\.topic === 'packages'/);
  assert.match(appCtxSrc, /window\.addEventListener\('focus', onFocus\)/);
  const tabRouterSrc = readRepo('apps/desktop/ui/src/components/shell/useWorkspaceTabRouter.ts');
  assert.match(tabRouterSrc, /onSwitchMode\(owner\)/);
  const studioSrc = readRepo('apps/desktop/ui/src/app/studio/page.tsx');
  assert.match(studioSrc, /targetMode === 'copilot' && !isWorkbenchActive\(owner\)/);
  assert.doesNotMatch(studioSrc, /autoActivatedRef/);
  assert.doesNotMatch(readRepo('apps/desktop/ui/src/components/workbenches/ResourceContent.tsx'), /autoActivatedWbRef/);
  const paletteSrc = readRepo('apps/desktop/ui/src/components/shell/CommandPalette.tsx');
  assert.match(paletteSrc, /Not Installed/);
  const onboardingSrc = readRepo('apps/desktop/ui/src/components/modals/setup/WorkbenchTopicOnboardingCard.tsx');
  assert.match(onboardingSrc, /Not installed/);
});

test('Orca Cockpits, Boss-Bots Symbiosis, QuantDinger Lab, Open-Science Cockpits, and 600 LOC ceiling (Waves 1-5)', () => {
  const readRepo = (rel) =>
    fs.readFileSync(fileURLToPath(new URL(`../../${rel}`, import.meta.url)), 'utf8');

  // 1. Cockpit presets + Team ('bot_activity') inspector tab on all 4 workbenches
  const { workbenchRegistry } = helpers('architecture/workbenchRegistry.ts', ['WorkbenchRegistry', 'workbenchRegistry'], {
    Activity: () => null, BookOpen: () => null, FileDiff: () => null, FileText: () => null,
    FolderTree: () => null, ShieldAlert: () => null, ShieldCheck: () => null, Sparkles: () => null, Users: () => null,
  });
  for (const wb of ['engineering', 'research', 'quant', 'copilot']) {
    const manifest = workbenchRegistry.resolve(wb);
    assert.ok(manifest && Array.isArray(manifest.cockpitPresets) && manifest.cockpitPresets.length >= 2, `${wb} missing cockpitPresets`);
    assert.ok(!workbenchRegistry.getInspectorTabs(wb).some((t) => t.id === 'bot_activity' || t.id === 'stage'), `${wb} should not duplicate Team or Stage in RightSidebar`);
  }

  // 2. Orca spatial helpers (preset layout + present_workbench_view surface router)
  const mockIcon = () => null;
  const { canonicalTabType, findScopedResourceTab, getTabType, urlFor } = helpers(
    'components/workbenches/workbenchResources.tsx',
    ['canonicalTabType', 'getTabType', 'urlFor', 'findScopedResourceTab'],
    {
      workbenchRegistry,
      DEFAULT_RESOURCES: [{ id: 'conversation', title: 'Chat' }, { id: 'alpha', title: 'Alpha Lab' }, { id: 'tearsheet', title: 'Backtest' }],
      MessageSquare: mockIcon,
      Bot: mockIcon,
    }
  );
  const { buildCockpitPresetLayout, resolvePresentSurfaceRoute } = helpers(
    'components/workbenches/orcaSpatialHelpers.ts',
    ['buildCockpitPresetLayout', 'resolvePresentSurfaceRoute'],
    {
      canvasReducer: reduce,
      reconcileCanvas,
      canonicalTabType,
      getTabType,
      DEFAULT_RESOURCES: [{ id: 'conversation', title: 'Chat' }, { id: 'alpha', title: 'Alpha Lab' }, { id: 'tearsheet', title: 'Backtest' }],
      findScopedResourceTab,
      urlFor,
    }
  );
  const presetTabs = [
    { id: 'c1', type: 'conversation', title: 'Chat', url: 'custos://chat/1' },
    { id: 'a1', type: 'alpha', title: 'Alpha Lab', url: 'custos://quant/alpha' },
    { id: 't1', type: 'tearsheet', title: 'Backtest', url: 'custos://quant/tearsheet' },
  ];
  const layout = buildCockpitPresetLayout({
    preset: { id: 'alpha-tearsheet', label: 'Alpha + Backtest', description: 'Split', tabs: ['alpha', 'tearsheet'], layout: 'review' },
    tabs: presetTabs,
    baseCanvas: createCanvas(['c1', 'a1', 't1'], 'a1'),
  });
  assert.equal(layout.focusTabId, 'a1');
  assert.equal(layout.nextTabs.length, 3);
  const litSurface = resolvePresentSurfaceRoute({ workbench_id: 'research', tab: 'literature', resource_id: 'doi:10.1/abc' });
  assert.equal(litSurface.owner, 'research');
  assert.equal(litSurface.tabId, 'literature');
  assert.match(litSurface.url, /source=doi%3A10\.1%2Fabc/);

  // 3. QuantDinger parameter extraction + cohort attribution + candle overlays
  const { parseParamAnnotations, updateParamInFormula } = helpers(
    'components/workbenches/quant/quantParamParser.ts',
    ['parseParamAnnotations', 'updateParamInFormula'],
    {
      PARAM_REGEX: /#\s*@param\s+([a-zA-Z0-9_]+)\s*=\s*(-?\d+(?:\.\d+)?)(?:\s+min\s*=\s*(-?\d+(?:\.\d+)?))?(?:\s+max\s*=\s*(-?\d+(?:\.\d+)?))?(?:\s+step\s*=\s*(\d+(?:\.\d+)?))?/g,
    }
  );
  const expr = 'ts_rank(roc(20), 60) # @param lookback=20 min=5 max=60 step=5';
  const params = parseParamAnnotations(expr);
  assert.equal(params.length, 1);
  assert.equal(params[0].name, 'lookback');
  assert.equal(params[0].value, 20);
  const updatedExpr = updateParamInFormula(expr, 'lookback', 35);
  assert.match(updatedExpr, /roc\(35\)/);
  assert.match(updatedExpr, /@param lookback=35/);
  assert.match(readRepo('apps/desktop/ui/src/components/workbenches/quant/AlphaSweepPanel.tsx'), /runStrategySweep/);
  assert.match(readRepo('apps/desktop/ui/src/components/workbenches/quant/TearsheetPane.tsx'), /Drawdown Brushing/);
  assert.match(readRepo('apps/desktop/ui/src/components/workbenches/quant/RiskAuditPane.tsx'), /CohortAttributionCharts/);
  assert.match(readRepo('apps/desktop/ui/src/components/workbenches/quant/ExecutionPane/CandlestickChart.tsx'), /computeQuantIndicators/);

  // 4. Open-Science Research Cockpits: CSV parser, integrity reviewer, markdown fulltext + deterministic DOI/claim extractor, out-of-order notebook
  const { parseDelimitedTable } = helpers('components/common/CsvTableChart.tsx', ['parseDelimitedTable'], {
    ArrowUpDown: () => null, BarChart3: () => null, MessageSquarePlus: () => null,
  });
  const tbl = parseDelimitedTable('epoch,loss,acc\n1,"0.42",0.81\n2,"0.18",0.94\n');
  assert.deepEqual(plain(tbl.headers), ['epoch', 'loss', 'acc']);
  assert.equal(tbl.rows.length, 2);
  assert.equal(tbl.rows[1][1], '0.18');

  const { auditClaimsIntegrity } = helpers('components/workbenches/research/TraceabilityReviewerCard.tsx', ['auditClaimsIntegrity'], {
    QUANT_PATTERN: /\b(\d+(?:\.\d+)?%?|p\s*[<≤=]\s*0?\.\d+|n\s*=\s*\d+|sharpe|accuracy|f1|auc|loss|latency|speedup)\b/i,
    STRONG_CAUSAL_PATTERN: /\b(proves?|causes?|guarantees?|definitely|always|eliminates?)\b/i,
    HEDGE_PATTERN: /\b(may|suggests?|correlat(?:es|ed)|associated|observed|under|within|relative to)\b/i,
    useNavigate: () => () => {}, AlertTriangle: () => null, Bot: () => null, CheckCircle2: () => null,
    MessageSquarePlus: () => null, ShieldAlert: () => null, ShieldCheck: () => null, buildBossRoomRoute: () => '/bots',
  });
  const auditRes = auditClaimsIntegrity([
    { id: 'c1', statement: 'This proves 99.4% accuracy on test benchmark.', level: 'L0_UNGROUNDED', confidenceScore: 0.9, invariants: [], evidenceLinks: [], createdAt: 1 },
  ]);
  assert.equal(auditRes.passed, false);
  assert.ok(auditRes.blockers >= 2 && auditRes.warnings >= 1);

  const { parseMarkdownSections, extractDeterministicClaimCandidates } = helpers(
    'components/workbenches/research/sourceImportHelpers.ts',
    ['parseMarkdownSections', 'extractDeterministicClaimCandidates']
  );
  const secs = parseMarkdownSections('# Intro\nFirst para.\n## Results\nAccuracy reaches 94.2% (DOI 10.1038/s41586-024-00001-1).');
  assert.equal(secs.length, 2);
  assert.equal(secs[1].heading, 'Results');
  const cands = extractDeterministicClaimCandidates(secs[1].body);
  assert.equal(cands.length, 1);
  assert.equal(cands[0].citedDois[0], '10.1038/s41586-024-00001-1');

  const { isCellOutOfOrder } = helpers('components/workbenches/research/NotebookWorkbenchPane.tsx', ['isCellOutOfOrder'], {
    useNavigate: () => () => {}, Play: () => null, Square: () => null, Plus: () => null, Trash2: () => null,
    ChevronUp: () => null, ChevronDown: () => null, Save: () => null, RotateCcw: () => null, RefreshCw: () => null,
    Upload: () => null, Download: () => null, Pencil: () => null, Sparkles: () => null, Bot: () => null,
    BookmarkPlus: () => null, AlertTriangle: () => null, daemonClient: {}, buildBossRoomRoute: () => '/bots',
    agentMutationStore: {}, useAgentMutationStore: () => ({ mutations: {}, candidates: [] }),
    MarkdownViewer: () => null, RedlineDiffView: () => null, WorkflowStarters: () => null,
    WorkbenchEmptyState: () => null, useAgentSurfaceSync: () => {},
  });
  assert.equal(isCellOutOfOrder([
    { id: 'a', cell_type: 'code', execution_count: 5 },
    { id: 'b', cell_type: 'code', execution_count: 2 },
  ], 1), true);
  assert.equal(isCellOutOfOrder([
    { id: 'a', cell_type: 'code', execution_count: 1 },
    { id: 'b', cell_type: 'code', execution_count: 2 },
  ], 1), false);

  // 5. File LOC ceiling enforcement (<= 600 LOC across Wave 1-5 files; <= 425 LOC on BlackboardAndWorktreeMatrix.tsx)
  const matrixLoc = readRepo('apps/desktop/ui/src/components/workbenches/bots/BlackboardAndWorktreeMatrix.tsx').split('\n').length;
  assert.ok(matrixLoc <= 425, `BlackboardAndWorktreeMatrix.tsx exceeds 425 LOC (${matrixLoc})`);
  for (const rel of [
    'apps/desktop/ui/src/api/daemon_client.ts',
    'apps/desktop/ui/src/api/workbenches/quant_client.ts',
    'apps/desktop/ui/src/app/dashboard/DashboardHeader.tsx',
    'apps/desktop/ui/src/app/dashboard/page.tsx',
    'apps/desktop/ui/src/components/workbenches/OrcaTabbedContainer.tsx',
    'apps/desktop/ui/src/components/workbenches/assistant/DraftsPane.tsx',
    'apps/desktop/ui/src/components/workbenches/assistant/OutboxPane.tsx',
    'apps/desktop/ui/src/components/workbenches/shared/NotesWorkbenchPane.tsx',
    'apps/desktop/ui/src/components/tasks/TaskDetailView.tsx',
    'apps/desktop/ui/src/components/workbenches/bots/BotsRoomSidebar.tsx',
    'apps/desktop/ui/src/components/workbenches/bots/BotMessageList.tsx',
    'apps/desktop/ui/src/components/workbenches/research/LiteraturePane.tsx',
    'apps/desktop/ui/src/components/workbenches/research/NotebookWorkbenchPane.tsx',
    'apps/desktop/ui/src/components/workbenches/research/FindingsPane.tsx',
    'apps/desktop/ui/src/components/workbenches/research/ArtifactInspector.tsx',
    'apps/desktop/ui/src/components/workbenches/research/ResearchSynthesisPane/ResearchSynthesisView.tsx',
    'apps/desktop/ui/src/components/workbenches/quant/AlphaStudioPane.tsx',
  ]) {
    const loc = readRepo(rel).split('\n').length;
    assert.ok(loc <= 600, `${rel} exceeds 600 LOC (${loc})`);
  }

  // 6. UI/UX optimization regression guards (accessibility, portals, contrast tokens, split containers)
  const pinPopover = readRepo('apps/desktop/ui/src/components/common/SpatialPinPopover.tsx');
  assert.match(pinPopover, /Escape/);
  assert.match(pinPopover, /addEventListener\('scroll', onScroll, true\)/);
  const actionIcon = readRepo('apps/desktop/ui/src/components/common/ActionIcon.tsx');
  assert.match(actionIcon, /xs:\s*'size-6/);
  assert.match(actionIcon, /text-on-accent/);
  const cockpitMenu = readRepo('apps/desktop/ui/src/components/workbenches/CockpitPresetMenu.tsx');
  assert.match(cockpitMenu, /createPortal\(/);
  assert.match(cockpitMenu, /Escape/);
  const orderTicket = readRepo('apps/desktop/ui/src/components/workbenches/quant/ExecutionPane/OrderTicketForm.tsx');
  assert.match(orderTicket, /useId/);
  assert.match(orderTicket, /<NativeSelect/);
  const badges = readRepo('apps/desktop/ui/src/components/workbenches/research/ResearchSynthesisPane/badges.tsx');
  assert.match(badges, /bg-task-active\/15 text-task-active/);
  assert.match(badges, /bg-task-blocked\/12 text-task-blocked/);
  const notesPane = readRepo('apps/desktop/ui/src/components/workbenches/shared/NotesWorkbenchPane.tsx');
  assert.match(notesPane, /className="wb-split/);
  const notesSidebar = readRepo('apps/desktop/ui/src/components/workbenches/shared/NotesSidebarList.tsx');
  assert.match(notesSidebar, /className="wb-master/);

  // Theme presets & Settings/Setup standardization guards
  const appearanceLib = readRepo('apps/desktop/ui/src/lib/appearance.ts');
  const themesCss = readRepo('apps/desktop/ui/src/styles/themes.css');
  for (const preset of ['nordic-slate', 'sage-editorial', 'amber-ledger', 'tokyo-dusk', 'rose-carbon']) {
    assert.ok(appearanceLib.includes(`'${preset}'`), `Missing preset ${preset} in appearance.ts`);
    assert.ok(themesCss.includes(`data-theme-preset="${preset}"`), `Missing CSS tokens for preset ${preset}`);
  }
  assert.match(readRepo('apps/desktop/ui/index.html'), /dataset\.themePreset/);
  for (const rel of [
    'apps/desktop/ui/src/components/modals/ManagementHubShell.tsx',
    'apps/desktop/ui/src/components/modals/settings/SettingsModal.tsx',
    'apps/desktop/ui/src/components/modals/settings/SettingsAppearanceSection.tsx',
    'apps/desktop/ui/src/components/modals/settings/SettingsGeneralPrivacyPanes.tsx',
    'apps/desktop/ui/src/components/modals/setup/SetupHubModal.tsx',
    'apps/desktop/ui/src/components/modals/account/AccountHubModal.tsx',
    'apps/desktop/ui/src/styles/themes.css',
  ]) {
    const loc = readRepo(rel).split('\n').length;
    assert.ok(loc <= 600, `${rel} exceeds 600 LOC (${loc})`);
  }
  const usagePopoverRoutes = readRepo('apps/desktop/ui/src/components/shell/UsagePopover.tsx');
  assert.match(usagePopoverRoutes, /openSetup\('ai-accounts'\)/);
  assert.match(usagePopoverRoutes, /openAccount\('quotas'\)/);
  assert.doesNotMatch(usagePopoverRoutes, /openSetup\('models'\)/);
  const accountHubSrc = readRepo('apps/desktop/ui/src/components/modals/account/AccountHubModal.tsx');
  assert.doesNotMatch(accountHubSrc, /Local Workspace Profile/);
  assert.match(accountHubSrc, /listGatewayKeys/);
  assert.match(accountHubSrc, /listAuthorityGrants/);
  const settingsSrc = readRepo('apps/desktop/ui/src/components/modals/settings/SettingsModal.tsx');
  assert.doesNotMatch(settingsSrc, /Personal &amp; Environment/);
  const storagePanelSrc = readRepo('apps/desktop/ui/src/components/modals/settings/WorkbenchStoragePanel.tsx');
  assert.doesNotMatch(storagePanelSrc, /window\.confirm/);
  assert.doesNotMatch(storagePanelSrc, /Rebuild Index/);

  // 7. Backend Wave 1 markers (SweepService + present_workbench_view + domain_metrics proof)
  assert.match(readRepo('apps/daemon/src/tool_executor/workbench_dispatch.rs'), /present_workbench_view/);
  assert.match(readRepo('platform/contracts/src/evidence/delegation_proof.rs'), /domain_metrics/);
  assert.match(readRepo('workbenches/quant/src/services/sweep.rs'), /pub struct SweepService/);
  const quantSweepClient = readRepo('apps/desktop/ui/src/api/workbenches/quant_client.ts');
  assert.match(quantSweepClient, /v1\.quant\.sweep\.evaluate/);
  assert.match(readRepo('apps/desktop/ui/src/components/workbenches/quant/AlphaSweepPanel.tsx'), /Re-evaluate pinned/);
  assert.match(readRepo('sdk/protocol/src/local_api/method_specs.rs'), /v1\.quant\.sweep\.evaluate/);

  // 8. Unified 4-Workbench OOP, Grounding, LiveRevisionGuard & VerificationSubthread markers
  const liveRevSrc = readRepo('apps/desktop/ui/src/api/live_revision.ts');
  assert.match(liveRevSrc, /export function markLiveRevision/);
  assert.match(liveRevSrc, /export function isStaleFetch/);
  assert.match(readRepo('apps/desktop/ui/src/api/global_events.ts'), /markLiveRevision/);
  const lineageTabSrc = readRepo('apps/desktop/ui/src/components/stage/StageLineageTab.tsx');
  assert.match(lineageTabSrc, /Verify Subthread/);
  assert.match(lineageTabSrc, /Rewind Check/);
  assert.match(lineageTabSrc, /ISOLATED_VERIFICATION_SUBTHREAD/);
  const gwSrc = readRepo('apps/desktop/ui/src/api/gateway_client.ts');
  assert.match(gwSrc, /resolveLineBlame/);
  assert.match(gwSrc, /forkReviewSubthread/);
  assert.match(gwSrc, /applyReviewSubthread/);
  assert.match(gwSrc, /settleExperimentFlag/);
  assert.match(readRepo('apps/desktop/ui/src/App.tsx'), /MotionConfig reducedMotion=\{appearance\.reduceMotion \? 'always' : 'user'\}/);
  assert.match(readRepo('apps/desktop/ui/src/components/workbenches/coding/FilesChangesPane/DiffReviewBlameBar.tsx'), /Fork Subthread/);
  assert.match(readRepo('apps/desktop/ui/src/lib/unifiedDiff.ts'), /parseUnifiedDiff/);
  assert.match(readRepo('apps/desktop/ui/src/architecture/workbenchRegistry.ts'), /tabType === 'stage' \|\| tabType === 'bots'/);
  assert.match(readRepo('apps/desktop/ui/src/components/common/ModalDialog.tsx'), /showModal\(\)/);
  assert.match(readRepo('apps/desktop/ui/src/components/common/Button.tsx'), /PRESS_TAP/);
  assert.match(readRepo('apps/desktop/ui/src/components/common/Badge.tsx'), /TONE_CLASSES/);
  assert.match(readRepo('apps/desktop/ui/src/components/common/Skeleton.tsx'), /animate-pulse/);
  assert.match(readRepo('apps/desktop/ui/src/lib/appEvents.ts'), /emitAppEvent/);
  assert.match(readRepo('apps/desktop/ui/src/components/workbenches/quant/RiskAuditPane.tsx'), /probeDirection/);
  assert.match(readRepo('apps/desktop/ui/src/api/live_run.ts'), /artifact_emitted/);
  assert.match(readRepo('apps/desktop/ui/src/api/live_run.ts'), /claim_submitted/);
  assert.match(readRepo('apps/desktop/ui/src/api/gateway_client.ts'), /custos_wins_preserved\?: boolean/);
  assert.match(readRepo('apps/desktop/ui/src/components/common/ModalDialog.tsx'), /aria-modal="true"/);
  assert.match(readRepo('apps/desktop/ui/src/hooks/useNativeBrowser.ts'), /dialog\[open\]/);
  assert.match(readRepo('apps/desktop/ui/src/components/workbenches/research/NotebookWorkbenchPane.tsx'), /onSwitchToMethods/);
  assert.match(readRepo('apps/desktop/ui/src/components/workbenches/quant/ExecutionPane/CandlestickChart.tsx'), /canvas\.clientWidth - 72/);
  assert.match(readRepo('apps/desktop/ui/src/components/modals/HelpModal.tsx'), /daemonInfo\.status === 'offline'/);
  assert.match(readRepo('apps/desktop/ui/src/api/live_revision.ts'), /MAX_LIVE_REVISIONS = 256/);
  assert.match(readRepo('apps/desktop/ui/src/api/gateway_client.ts'), /promoteReviewSubthread/);
  assert.match(readRepo('apps/desktop/ui/src/components/stage/StageLineageTab.tsx'), /handleConfirmRewind/);
  assert.match(readRepo('apps/desktop/ui/src/components/workbenches/coding/FilesChangesPane/DiffReviewBlameBar.tsx'), /includeHistory: true/);
  assert.doesNotMatch(readRepo('apps/desktop/ui/src/components/workbenches/coding/FilesChangesPane/FilesCommitBar.tsx'), /Custos-Evidence-Digest/);
  const sandboxDocs = readRepo('apps/desktop/ui/src/components/chat/artifacts/artifactSandboxDocs.ts');
  assert.doesNotMatch(sandboxDocs, /cdn\.tailwindcss\.com|esm\.sh|cdn\.jsdelivr\.net/);
  assert.match(sandboxDocs, /Content-Security-Policy/);
  assert.match(sandboxDocs, /connect-src 'none'/);
  assert.match(sandboxDocs, /script-src[^"]*blob:/);
  assert.match(readRepo('apps/desktop/ui/vite.config.ts'), /Access-Control-Allow-Origin/);
  assert.match(readRepo('apps/desktop/ui/src/api/global_events.ts'), /wasDisconnected/);
  assert.match(readRepo('apps/desktop/ui/src/components/workbenches/coding/FilesChangesPane/FilesChangesView.tsx'), /a\.filePath === selectedPath/);
  assert.match(readRepo('apps/desktop/ui/src/components/workbenches/assistant/router.tsx'), /taskId=\{params\.get\('task'\)/);
  assert.match(readRepo('apps/desktop/ui/src/components/chat/SubthreadResolutionStrip.tsx'), /listReviewSubthreads/);
  assert.match(readRepo('apps/desktop/ui/src/components/workbenches/research/ResearchSynthesisPane/GroundedEvidenceBadge.tsx'), /STRICT-GROUNDED/);
  assert.match(readRepo('apps/desktop/ui/src/context/GovernanceContext.tsx'), /isStaleFetch\('governance:snapshot'/);
  const stageContext = readRepo('apps/desktop/ui/src/components/stage/StageContext.tsx');
  assert.match(stageContext, /isStaleFetch\('stage:shelf'/);
  assert.match(stageContext, /const selectVersion[\s\S]*?followLiveArtifact\.current = false;/);
  assert.match(stageContext, /if \(!followLiveArtifact\.current\) \{\s*setUnreadUpdate\(true\);/);
  assert.match(readRepo('apps/desktop/ui/src/api/gateway_client.ts'), /getExperimentTree/);
  assert.match(readRepo('apps/desktop/ui/src/components/workbenches/research/ExperimentTreeCanvas.tsx'), /CompareToParentChart/);
  assert.match(readRepo('apps/desktop/ui/src/components/workbenches/research/RunsLedgerPane.tsx'), /ExperimentTreeCanvas/);
});

test('Thread-first 38/62 Artifact split, non-3rd-column reuse, dual-close sync & Single-Registry OOP (Wave 1)', () => {
  const { resolveStagePlacement, pickStageCanvasGroupId } = helpers(
    'components/stage/placement.ts',
    ['resolveStagePlacement', 'pickStageCanvasGroupId'],
  );
  assert.equal(resolveStagePlacement({ viewportWidth: 1440, splitOpen: false, canvasGroupCount: 1 }), 'canvas');
  assert.equal(resolveStagePlacement({ viewportWidth: 1000, splitOpen: false, canvasGroupCount: 1 }), 'zen');

  const picked = pickStageCanvasGroupId(
    [
      { id: 'g-chat', activeTabId: 't-chat', tabs: [{ id: 't-chat', type: 'conversation' }] },
      { id: 'g-side', activeTabId: 't-files', tabs: [{ id: 't-files', type: 'files' }] },
    ],
    'g-chat',
  );
  assert.equal(picked, 'g-side');

  const baseCanvas = createCanvas(['t-chat', 't-stage'], 't-chat');
  const splitResult = reduce(baseCanvas, {
    type: 'split',
    groupId: baseCanvas.root.id,
    newGroupId: 'g-stage',
    axis: 'horizontal',
    tabId: 't-stage',
    ratio: 38,
  });
  assert.equal(splitResult.root.kind, 'split');
  assert.equal(splitResult.root.ratio, 38);

  const collapsed = reduce(splitResult, { type: 'removeGroup', groupId: 'g-stage' });
  assert.equal(collapsed.root.kind, 'group');

  const readUi = (p) => fs.readFileSync(path.resolve('apps/desktop/ui/src', p), 'utf8');
  const bridgeSrc = readUi('components/stage/useStageCanvasBridge.ts');
  assert.match(bridgeSrc, /'split'/);
  assert.match(bridgeSrc, /38/);

  const orcaSrc = readUi('components/workbenches/OrcaTabbedContainer.tsx');
  assert.match(orcaSrc, /pickStageCanvasGroupId/);
  assert.match(orcaSrc, /notifyCanvasClosed/);
  assert.match(orcaSrc, /dispatchEvent\(new Event\('resize'\)\)/);

  const stagePanelSrc = readUi('components/stage/SovereignStagePanel.tsx');
  assert.match(stagePanelSrc, /StageHeaderBar/);

  const regSrc = readUi('architecture/workbenchRegistry.ts');
  assert.match(regSrc, /resolvePodId\(/);
  assert.match(regSrc, /podId: 'coding'/);
  assert.match(regSrc, /podId: 'assistant'/);
});

test('OpenResearch Grounded Inline Tokens: MDAST html node parser, code-fence ignore, anti-spoof pill & zero rehype-raw (Wave 3)', () => {
  const { extractGroundedTokensFromMarkdown, remarkGroundedTokens, stableTokenSignature } = helpers(
    'components/chat/tokens/remarkGroundedTokens.ts',
    ['SELF_CLOSING_TAG_RE', 'INLINE_SELF_CLOSING_RE', 'PARTIAL_STREAM_TAG_RE', 'ATTR_RE', 'parseTagAttrs', 'buildTokenProps', 'extractGroundedTokensFromMarkdown', 'stableTokenSignature', 'remarkGroundedTokens'],
  );
  const sample = 'See <run id="att_9" label="Run 9" /> and `<run id="ignored" />` plus ```\n<claim id="ignored_2" />\n``` and <metric strategy="s1" key="sharpe" label="Sharpe 4.2" />';
  const extracted = extractGroundedTokensFromMarkdown(sample);
  assert.equal(extracted.length, 2);
  assert.equal(extracted[0].id, 'att_9');
  assert.equal(extracted[1].kind, 'metric');
  assert.equal(extracted[1].strategy, 's1');
  assert.ok(stableTokenSignature(extracted).includes('att_9'));

  // Verify CommonMark MDAST `html` nodes are converted and `code` / unknown HTML nodes are untouched
  const fakeTree = {
    type: 'root',
    children: [
      {
        type: 'paragraph',
        children: [
          { type: 'html', value: '<run id="att_9" label="ok" />' },
          { type: 'html', value: '<script>alert(1)</script>' },
          { type: 'inlineCode', value: '<claim id="code_ignored" />' },
        ],
      },
    ],
  };
  remarkGroundedTokens({ isStreaming: false })(fakeTree);
  const pChildren = fakeTree.children[0].children;
  assert.equal(pChildren[0].type, 'groundedToken');
  assert.equal(pChildren[0].data.hName, 'grounded-token');
  assert.equal(pChildren[1].type, 'html');
  assert.equal(pChildren[2].type, 'inlineCode');

  const mdSrc = fs.readFileSync(path.resolve('apps/desktop/ui/src/components/chat/ConversationMarkdown.tsx'), 'utf8');
  assert.doesNotMatch(mdSrc, /rehype-raw/);
  assert.match(fs.readFileSync(path.resolve('apps/desktop/ui/src/components/chat/tokens/GroundedTokenPill.tsx'), 'utf8'), /db_display_value/);
});

test('Unified SpatialSelectionAdapter, SubthreadPeekDrawer & 4-Workbench Ask Why wiring (Wave 4)', () => {
  const {
    codingSelectionAdapter,
    researchSelectionAdapter,
    quantBrushSelectionAdapter,
    copilotDocSelectionAdapter,
    stageSelectionAdapter,
  } = helpers('architecture/spatialSelection.ts', [
    'codingSelectionAdapter',
    'researchSelectionAdapter',
    'quantBrushSelectionAdapter',
    'copilotDocSelectionAdapter',
    'stageSelectionAdapter',
  ]);
  assert.equal(codingSelectionAdapter.toAnchorSelector({ relPath: 'a.rs', startLine: 2, endLine: 5, excerpt: 'x' }).kind, 'code_range');
  assert.equal(researchSelectionAdapter.toAnchorSelector({ claimId: 'c1', excerpt: 'y' }).kind, 'research_claim');
  assert.deepEqual(
    quantBrushSelectionAdapter.toAnchorSelector({ strategyId: 's1', tearsheetId: 't1', metricKey: 'drawdown', sliceRange: [3, 9], summary: 'z' }).slice_range,
    [3, 9],
  );
  assert.equal(copilotDocSelectionAdapter.supportsInlineEdit, true);
  assert.equal(stageSelectionAdapter.toAnchorSelector({ artifactId: 'a1', version: 2, exactText: 'hi' }).kind, 'artifact_span');

  const readUi = (p) => fs.readFileSync(path.resolve('apps/desktop/ui/src', p), 'utf8');
  assert.match(readUi('components/common/SubthreadPeekDrawer.tsx'), /askReviewSubthread/);
  assert.match(readUi('components/common/SubthreadPeekDrawer.tsx'), /resolveReviewSubthread/);
  assert.match(readUi('components/stage/stageBridge.ts'), /rect:\{top:br\.top/);
  assert.match(readUi('components/workbenches/quant/TearsheetPane.tsx'), /quantBrushSelectionAdapter/);
  assert.match(readUi('components/workbenches/coding/FilesChangesPane/DiffViewerCanvas.tsx'), /e\.shiftKey/);
  assert.match(readUi('components/chat/SubthreadResolutionStrip.tsx'), /ConversationMarkdown/);
});

test('Chrome Budget & Telemetry Visibility: 3-toggle TopBar (Left/Bottom/Right) and full StatusBar defaults', () => {
  const topBarActionCount = (appTopBarSource.match(/<ActionIcon\b/g) || []).length;
  assert.equal(topBarActionCount, 3, `AppTopBar must keep 3 layout toggle ActionIcons (got ${topBarActionCount})`);
  assert.match(appStatusBarSource, /const DEFAULT_ITEMS: StatusBarItemId\[\] = \['usage', 'tokens', 'ports', 'resources'\];/);
  const quantSidebarSrc = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/shell/sidebar/QuantStrategyExplorer.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(quantSidebarSrc, /No quantitative strategies yet/);
  const riskAuditSrc = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/workbenches/quant/RiskAuditPane.tsx', import.meta.url), 'utf8');
  assert.ok(riskAuditSrc.indexOf('Verifier Profiles:') > riskAuditSrc.indexOf('HumanAgentGuide'));
  const filesViewSrc = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/workbenches/coding/FilesChangesPane/FilesChangesView.tsx', import.meta.url), 'utf8');
  assert.match(filesViewSrc, /selectedWorkspaceId && \(selectedPath \|\| changedFileList\.length > 0\)[\s\S]*?<TurnReviewLensBar/);
});

test('reviewed Git tree, Quant task scope and Quick Launch focus remain bound to the selected target', () => {
  const readSource = (rel) => fs.readFileSync(new URL(`../../apps/desktop/ui/src/${rel}`, import.meta.url), 'utf8');
  const quickLaunch = readSource('components/workbenches/TabQuickLaunchMenu.tsx');
  const gitShip = readSource('components/workbenches/coding/FilesChangesPane/FilesCommitBar.tsx');
  const quantRouter = readSource('components/workbenches/quant/router.tsx');
  const canvasCss = readSource('styles/canvas.css');
  const workspaceShell = readSource('components/shell/AppWorkspaceShell.tsx');
  assert.match(quickLaunch, /restoreFocusOnCloseRef\.current\s*=\s*true/);
  assert.match(quickLaunch, /trigger\.focus\(\)/);
  assert.match(canvasCss, /\.canvas-tab-close\s*\{[^}]*width:\s*24px;[^}]*height:\s*24px/s);
  assert.match(gitShip, /expected_head_oid:\s*reviewSnapshot\.head_oid/);
  assert.match(gitShip, /expected_tree_oid:\s*reviewSnapshot\.tree_oid/);
  assert.match(gitShip, /Refresh reviewed tree/);
  assert.doesNotMatch(quantRouter, /fallbackQuantTask/);
  assert.ok(workspaceShell.includes('allSessionsRef.current'));
  assert.ok(workspaceShell.includes('That conversation is no longer available'));
});

test('Research ArtifactsPane maps v1.artifacts.get version/created_at/run_id accurately and fences list requests by workbench/epoch', () => {
  const { mapArtifactDetailToInspectorData } = helpers(
    'components/workbenches/research/ArtifactsWorkbenchPane.tsx',
    ['mapArtifactDetailToInspectorData'],
  );

  // Current v1.artifacts.get wire shape (version=3, created_at, run_id; no latest_version/content_version/timestamp)
  const v3 = mapArtifactDetailToInspectorData({
    artifact_id: 'art_123',
    artifact_path: 'artifacts/fig_1.md',
    version: 3,
    title: 'Figure 1 Analysis',
    content: '# v3 content',
    created_at: 1700000003,
    versions: [
      { version: 1, created_at: 1700000001, run_id: 'run_1' },
      { version: 2, created_at: 1700000002, run_id: 'run_2' },
      { version: 3, created_at: 1700000003, run_id: 'run_3' },
    ],
  });
  assert.equal(v3.currentVersion, 3);
  assert.equal(v3.latestVersion, 3);
  assert.equal(v3.artifactId, 'art_123');
  assert.equal(v3.inspectorData.activeVersion, 'v3');
  assert.equal(v3.inspectorData.versions[0].contentAvailable, false);
  assert.equal(v3.inspectorData.versions[2].contentAvailable, true);
  assert.equal(v3.inspectorData.versions[2].code, '# v3 content');
  assert.equal(v3.inspectorData.versions[2].timestamp, 1700000003000);
  assert.equal(v3.inspectorData.versions[2].executionLog, 'Produced by run: run_3');

  // Legacy wire shape (latest_version / content_version / timestamp / produced_by_run_id)
  const legacy = mapArtifactDetailToInspectorData({
    artifact_path: 'artifacts/old.py',
    latest_version: 2,
    content_version: 2,
    content: 'print(2)',
    versions: [
      { version: 1, timestamp: 1700000010, produced_by_run_id: 'old_1' },
      { version: 2, timestamp: 1700000020, produced_by_run_id: 'old_2' },
    ],
  });
  assert.equal(legacy.currentVersion, 2);
  assert.equal(legacy.inspectorData.activeVersion, 'v2');
  assert.equal(legacy.inspectorData.versions[1].contentAvailable, true);
  assert.equal(legacy.inspectorData.versions[1].timestamp, 1700000020000);
  assert.equal(legacy.inspectorData.versions[1].executionLog, 'Produced by run: old_2');

  const paneSrc = fs.readFileSync(
    new URL('../../apps/desktop/ui/src/components/workbenches/research/ArtifactsWorkbenchPane.tsx', import.meta.url),
    'utf8',
  );
  assert.match(paneSrc, /workbench_id:\s*workbenchId/);
  assert.match(paneSrc, /if\s*\(listEpoch\s*!==\s*listEpochRef\.current\)\s*return;/);
  assert.match(paneSrc, /version:\s*viewedVersion\s*\?\?\s*mappedDetail\?\.currentVersion\s*\?\?\s*1/);
});
