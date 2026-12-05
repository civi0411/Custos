import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import path from 'node:path';
import { tmpdir } from 'node:os';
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
  assert.match(rightSidebarSource, /Pin active resource in Right Sidebar/);
  assert.match(appTopBarSource, /ariaLabel="Toggle Right Sidebar"/);
  assert.match(appTopBarSource, /tooltip=\{`Toggle Right Sidebar/);
  assert.doesNotMatch(appTopBarSource + rightSidebarSource + rightDockPanelsSource + dockPrimitivesSource, /Workbench Dock|Workspace Dock|Dock Error|Refresh dock/);
  assert.match(rightSidebarSource, /event\.key === 'Escape'[\s\S]*?closeInspector\(\)/);
});
test('global shell keeps run lifecycle in Supervision instead of duplicating Agent Activity', () => {
  assert.match(appTopBarSource, /ariaLabel=\{`\$\{isDownSidebarOpen \? 'Close' : 'Open'\} Down Sidebar`\}/);
  assert.match(appTopBarSource, /ariaPressed=\{isDownSidebarOpen\}/);
  assert.match(appTopBarSource, /useDownSidebar\(\)/);
  assert.match(actionIconSource, /aria-pressed=\{ariaPressed\}/);
  assert.ok(appTopBarSource.indexOf('icon={isSidebarCollapsed ? PanelLeft : PanelLeftClose}') < appTopBarSource.indexOf('icon={PanelBottom}'));
  assert.ok(appTopBarSource.indexOf('icon={PanelBottom}') < appTopBarSource.indexOf('icon={PanelRight}'));
  assert.match(downSidebarSource, /export const DownSidebarProvider/);
  assert.match(downSidebarSource, /export const useDownSidebar/);
  assert.match(downSidebarSource, /No run selected/);
  assert.match(downSidebarSource, /if \(!isOpen\) return null/);
  assert.match(rootLayoutSource, /<DownSidebarProvider>/);
  assert.doesNotMatch(downSidebarSource + runInspectorSource, /CustomEvent|addEventListener/);
  assert.doesNotMatch(rightSidebarSource, /Agent Activity/);
});
test('run logs have one canonical panel and stay scoped to one run', () => {
  assert.match(runInspectorSource, /selectRun\(\{ runId, sessionId, taskId, status: detail\?\.run\.status \}\)/);
  assert.match(runInspectorSource, /openLogs\(\{ runId, sessionId, taskId, status: detail\?\.run\.status \}\)/);
  assert.doesNotMatch(runInspectorSource, /Correlated Logs|StructuredLogStream/);
  assert.match(downSidebarSource, /<StructuredLogStream logs=\{logs\} \/>/);
  assert.match(rootLayoutSource, /<DownSidebar \/>/);
  assert.match(downSidebarSource, /listSupervisionLogs\(\{ run_id: target\.runId, limit: 300 \}\)/);
  assert.match(downSidebarSource, /entry\.run_id === target\.runId/);
  assert.match(downSidebarSource, /setInterval\(\(\) => void refresh\(\), 5000\)/);
  assert.match(downSidebarSource, /getRunWaterfall\(target\.runId\)/);
  assert.match(downSidebarSource, /updateStatus\(target\.runId, waterfall\.run\.status\)/);
  assert.match(downSidebarSource, /Open this run in Supervision/);
  assert.match(downSidebarSource, /No telemetry logs were recorded for this run/);
  assert.match(downSidebarSource, /aria-label="Down Sidebar: Run Logs"/);
  assert.match(dashboardPageSource, /item\.run_id === runId && \(!sessionId \|\| item\.sessionId === sessionId\)/);
  assert.match(dashboardPageSource, /setBucket\(supervisionBucket\(run\.status\)\)/);
});
test('right sidebar selects a valid lens tab during the first render after workbench switch', () => {
  assert.match(rightSidebarSource, /const renderedTabId = tabs\.some\(\(tab\) => tab\.id === activeTabId\) \? activeTabId : tabs\[0\]\.id/);
  assert.match(rightSidebarSource, /const selected = renderedTabId === tab\.id/);
  assert.match(rightSidebarSource, /tabId=\{renderedTabId\}/);
  assert.match(rightSidebarSource, /inspector-tab-\$\{renderedTabId\}/);
});
test('empty resource canvas describes each workbench and avoids a duplicate resource opener', () => {
  for (const title of ['Coding workspace', 'Research workspace', 'Copilot workspace', 'Quant workspace']) {
    assert.ok(orcaTabbedContainerSource.includes(`title: '${title}'`), `${title} empty state should be defined`);
  }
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
  const initialWorkspaceEffect = filesChangesViewSource.match(/useEffect\(\(\) => \{\s*if \(initialWorkspaceId && appliedInitialWorkspace\.current !== initialWorkspaceId && workspaces\.some\(\(workspace\) => workspace\.id === initialWorkspaceId\)\) \{[\s\S]*?\n  \}, \[initialWorkspaceId, workspaces\]\);/);
  assert.ok(initialWorkspaceEffect, 'initial workspace synchronization effect must stay scoped and testable');
  assert.match(initialWorkspaceEffect[0], /selectedWorkspaceIdRef\.current !== initialWorkspaceId/);
  assert.match(initialWorkspaceEffect[0], /setSelectedPath\(null\)/);
  assert.match(filesChangesViewSource, /useState<string \| null>\(initialFilePath \|\| null\)/);
  assert.match(filesChangesViewSource, /if \(initialFilePath && initialFilePath !== selectedPath\) \{\s*setSelectedPath\(initialFilePath\);/);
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
  assert.match(appStatusBarSource, /aria-haspopup="dialog"/);
  assert.match(appStatusBarSource, /aria-expanded=\{isUsageOpen\}/);
  assert.match(appStatusBarSource, /aria-expanded=\{isResourceOpen\}/);
  assert.match(appStatusBarSource, /restoreFocus=\{\(\) => usageTriggerRef\.current\?\.focus\(\)\}/);
  assert.match(appStatusBarSource, /restoreFocus=\{\(\) => resourceTriggerRef\.current\?\.focus\(\)\}/);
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
  for (const [mode, expected] of [['engineering', ['files', 'agents', 'terminal']], ['research', ['literature', 'lab', 'artifacts']], ['copilot', ['drafts', 'notes', 'automations']]]) {
    const ids = workbenchResourceIds(mode);
    assert.equal(ids.length, new Set(ids).size);
    for (const id of [...expected, 'conversation', 'notes', 'browser']) assert.ok(ids.includes(id));
  }
  assert.deepEqual(plain(workbenchResourceIds('code')), plain(workbenchResourceIds('engineering')));
  assert.ok(!workbenchResourceIds('copilot').includes('lab'));
  assert.deepEqual(plain(workbenchResourceIds('copilot', false)), ['drafts', 'outbox', 'automations', 'connections']);
  assert.ok(!workbenchResourceIds('research', false).includes('conversation'));
});

test('composer drafts stay with their session across navigation and shared renderers', () => {
  const window = new EventTarget();
  let notifications = 0;
  window.addEventListener('custos:composer-updated', () => notifications++);
  const api = helpers('components/chat/ConversationPane.tsx', ['conversationDrafts', 'readConversationDraft', 'writeConversationDraft', 'appendConversationDraft'], { window, Event });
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
  const api = helpers('components/chat/ConversationPane.tsx', ['conversationDrafts', 'readConversationDraft', 'writeConversationDraft', 'clearAcceptedConversationDraft'], { window, Event });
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

const history = helpers('app/history/page.tsx', ['conversationHistoryRows', 'historyWorkbench', 'userHistoryTasks']);
test('history uses canonical session existence and exact membership, independent of active workspace', () => {
  const rows = history.conversationHistoryRows([{ id: 'a', created_at: '2026-01-01' }, { id: 'a', created_at: '2026-01-01' }, { id: 'unfiled', created_at: '2026-01-02' }], { Project: [{ id: 'a', title: 'Actual', taskId: 't', pack: 'research' }, { id: 'stale', title: 'Deleted' }] });
  assert.equal(rows.length, 2);
  assert.equal(rows[0].project, 'Project');
  assert.equal(rows[0].taskId, 't');
  assert.equal(rows[1].project, undefined);
  assert.equal(history.historyWorkbench('research'), 'research');
  assert.equal(history.historyWorkbench('unknown'), undefined);
  assert.deepEqual(plain(history.userHistoryTasks([{ id: 'goal' }, { id: 'internal', metadata: { kind: 'conversation_chat_turn' } }, { id: 'turn', metadata: { turn_task: true } }])), [{ id: 'goal' }]);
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

test('Research notebook, runs and training are peer resources with independent tab identities', () => {
  const { workbenchResourceIds } = helpers('components/workbenches/workbenchResources.tsx', ['workbenchResourceIds']);
  const resources = workbenchResourceIds('research');
  for (const id of ['lab', 'runs', 'training', 'terminal', 'files']) assert.ok(resources.includes(id));
  let state = createCanvas(['notebook', 'runs', 'training']);
  state = reduce(state, { type: 'split', groupId: 'root', newGroupId: 'runs-pane', axis: 'horizontal', tabId: 'runs' });
  state = reduce(state, { type: 'split', groupId: 'runs-pane', newGroupId: 'training-pane', axis: 'vertical', tabId: 'training' });
  invariant(state, ['notebook', 'runs', 'training']);
  assert.equal(canvasGroups(state.root).length, 3);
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
    { CopilotOwlIcon: mockIcon, CodingOwlIcon: mockIcon, ResearchOwlIcon: mockIcon, QuantOwlIcon: mockIcon, Code2: mockIcon, FlaskConical: mockIcon, Bot: mockIcon, TrendingUp: mockIcon, Download: mockIcon, AlertCircle: mockIcon }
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

test('settings navigation preserves local runtime aliases through the modal slice', () => {
  const values = [];
  const { useModalsSlice } = helpers('context/app/modals.ts', ['useModalsSlice'], {
    useState: value => [typeof value === 'function' ? value() : value, next => values.push(next)],
    useCallback: fn => fn,
    useEffect: () => { },
  });
  const modals = useModalsSlice({ showToast: () => { } });
  for (const tab of ['local', 'runtime', 'diagnostics', 'cloud', 'tools']) {
    values.length = 0;
    modals.openAiSetup(tab);
    assert.deepEqual(values, [tab, false, true]);
  }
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

test('history preserves Quant workbench identity', () => {
  const { historyWorkbench } = helpers('app/history/page.tsx', ['historyWorkbench']);
  assert.equal(historyWorkbench('quant'), 'quant');
  assert.equal(historyWorkbench('coding'), 'engineering');
  assert.equal(historyWorkbench('assistant'), 'copilot');
  assert.equal(historyWorkbench('unknown'), undefined);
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
  const stage = namedHandler('components/workbenches/coding/FilesChangesPane/FilesChangesView.tsx', 'handlePrimaryAction', {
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
  const probe = spawnSync(process.execPath, [launcher, 'dev', '--no-watch', '--config', JSON.stringify({ build: { beforeDevCommand: 'node -e "console.log(process.cwd());process.exit(42)"' } })], { cwd: tmpdir(), encoding: 'utf8' });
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

test('Boss and Bots outfit sprite math preserves 5x4 coordinates, G1 hard-hat offset, and reviewer base replacement', () => {
  const src = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/workbenches/bots/BotAvatar.tsx', import.meta.url), 'utf8');
  assert.match(src, /const xOffset = mascot === 'G1' && outfit === 'hard-hat' \? 0\.125 : 0;/);
  assert.match(src, /width: '500%'/);
  assert.match(src, /height: '400%'/);
  assert.match(src, /const hideBaseMascot = outfit === 'reviewer';/);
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

test('Boss & Bots Room 7 interaction surfaces enforce SecuritySurface, room-aware companion, and @mention a11y', () => {
  const dock = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/workbenches/bots/BotApprovalDock.tsx', import.meta.url), 'utf8');
  const composer = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/workbenches/bots/BotRoomComposer.tsx', import.meta.url), 'utf8');
  const companion = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/shell/right-sidebar/BotCompanionPanel.tsx', import.meta.url), 'utf8');
  const pane = fs.readFileSync(new URL('../../apps/desktop/ui/src/components/workbenches/bots/BotsWorkbenchPane.tsx', import.meta.url), 'utf8');
  assert.match(dock, /<SecuritySurface/);
  assert.match(dock, /Approve All Safe/);
  assert.match(composer, /role="listbox"/);
  assert.match(composer, /if \(mode !== 'room' && !isBoss\) return null;/);
  assert.match(companion, /updatePersonaRoom/);
  assert.match(companion, /activeRoomId/);
  assert.match(pane, /chosen_topology/);
  assert.match(pane, /dispatched_runs/);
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
  assert.match(footer, /Reveal current workspace/);
  assert.match(lifecycle, /archiveWorkspace/);
  assert.match(lifecycle, /custos:sleep-workspace/);
  assert.match(bots, /CollapsibleSection/);
  assert.match(dock, /CollapsibleSection/);
  assert.doesNotMatch(tree, /\bpy-0\.2\b/);
  assert.doesNotMatch(bots, /\bpy-0\.2\b/);
  assert.match(bots, /allow_bot_handoff/);
});
