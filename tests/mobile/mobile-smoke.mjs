import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MOBILE_ROOT = path.join(ROOT, 'apps/mobile');

function walkSourceFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name.startsWith('.')) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkSourceFiles(full));
    } else if (/\.(ts|tsx|js|mjs|cjs|css|json|rb|swift|kt)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

test('Mobile has zero StablyAI/Orca remnants and zero copyrighted /bot-mascots/ sprites', () => {
  assert.equal(fs.existsSync(path.join(MOBILE_ROOT, 'native/google-services.json')), false);
  assert.equal(fs.existsSync(path.join(MOBILE_ROOT, 'ui/assets/bot-mascots')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'apps/desktop/ui/public/bot-mascots')), false);

  const appfile = fs.readFileSync(path.join(MOBILE_ROOT, 'native/fastlane/Appfile'), 'utf8');
  assert.doesNotMatch(appfile, /stably|orca/i);
  assert.match(appfile, /dev\.custos\.mobile/);

  const appJson = fs.readFileSync(path.join(MOBILE_ROOT, 'ui/app.json'), 'utf8');
  assert.doesNotMatch(appJson, /google-services\.json/);
  assert.match(appJson, /#171716/);

  const scannedFiles = [
    ...walkSourceFiles(path.join(MOBILE_ROOT, 'ui/src')),
    ...walkSourceFiles(path.join(MOBILE_ROOT, 'native')),
  ];
  assert.ok(scannedFiles.length > 0);
  for (const file of scannedFiles) {
    const content = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(
      content,
      /\borca\b|orca-|stably/i,
      `Legacy identifier found in ${path.relative(ROOT, file)}`,
    );
  }
});

test('Mobile shares exact Desktop Warm Obsidian & Warm Paper tokens and 16 original Custos mascots', () => {
  const tokens = fs.readFileSync(
    path.join(MOBILE_ROOT, 'native/core/domain/CustosThemeTokens.ts'),
    'utf8',
  );
  assert.match(tokens, /#171716/);
  assert.match(tokens, /#faf9f6/);
  assert.match(tokens, /#47d7a8/);
  assert.match(tokens, /#0f766e/);

  const mascotDir = path.join(MOBILE_ROOT, 'ui/public/custos-mascots');
  const files = fs
    .readdirSync(mascotDir)
    .filter((f) => f.endsWith('.webp') && !f.endsWith('-rim.webp'));
  assert.equal(files.length, 16);
  assert.ok(files.includes('snowy-owl.webp'));
  assert.ok(files.includes('red-fox.webp'));
});

test('Mobile enforces F02-honest Quant halt copy, real ticket pairing, and Owl-only TopBar', () => {
  const ops = fs.readFileSync(path.join(MOBILE_ROOT, 'ui/src/screens/OpsScreen.tsx'), 'utf8');
  assert.match(ops, /Does not cancel live broker orders/);
  assert.match(ops, /Confirm Halt/);

  const pairing = fs.readFileSync(
    path.join(MOBILE_ROOT, 'native/core/application/PairingService.ts'),
    'utf8',
  );
  assert.match(pairing, /v1\.pairing\.exchange/);
  assert.match(pairing, /ticket,/);
  assert.match(pairing, /crypto\.getRandomValues/);
  assert.doesNotMatch(pairing, /mob_pk_/);

  const app = fs.readFileSync(path.join(MOBILE_ROOT, 'ui/src/App.tsx'), 'utf8');
  assert.match(app, /\/assets\/custos-owl\.png/);
  assert.doesNotMatch(app, />\s*Custos\s*</);
});

test('Mobile 2.0 delivers Spatial Workspace Stage, Git Staging/Commit, Virtual Terminal Keybar & PowerComposer', () => {
  const stage = fs.readFileSync(
    path.join(MOBILE_ROOT, 'ui/src/screens/workspace-stage/WorkspaceSessionStage.tsx'),
    'utf8',
  );
  const stageSidebar = fs.readFileSync(
    path.join(MOBILE_ROOT, 'ui/src/screens/workspace-stage/StageSpatialSidebar.tsx'),
    'utf8',
  );
  assert.match(stage, /mob-stage-root/);
  assert.match(stageSidebar, /Other Workspaces/);

  const gitDrawer = fs.readFileSync(
    path.join(MOBILE_ROOT, 'ui/src/screens/workspace-stage/MobileSourceControlDrawer.tsx'),
    'utf8',
  );
  assert.match(gitDrawer, /Stage All/);
  assert.match(gitDrawer, /Ask Agent/);

  const termDrawer = fs.readFileSync(
    path.join(MOBILE_ROOT, 'ui/src/screens/workspace-stage/MobileTerminalAndFilesDrawer.tsx'),
    'utf8',
  );
  assert.match(termDrawer, /mob-keybar/);

  const composer = fs.readFileSync(
    path.join(MOBILE_ROOT, 'ui/src/components/PowerComposer.tsx'),
    'utf8',
  );
  assert.match(composer, /beginSend/);
  assert.match(composer, /rollbackFailedSend/);
});

test('Mobile enforces Expo entry/config hygiene, triage normalization, sequential PTY polling & SSE recovery', () => {
  const indexJs = fs.readFileSync(path.join(MOBILE_ROOT, 'ui/index.js'), 'utf8');
  assert.match(indexJs, /expo-router\/entry/);
  assert.doesNotMatch(
    indexJs,
    /plural-rules-polyfill|push-background-dismissal|paired-e2ee-native/,
  );

  const appConfig = fs.readFileSync(path.join(MOBILE_ROOT, 'ui/app.config.js'), 'utf8');
  assert.doesNotMatch(appConfig, /native-build-cache\.cjs/);

  const metroConfig = fs.readFileSync(path.join(MOBILE_ROOT, 'ui/metro.config.js'), 'utf8');
  assert.doesNotMatch(metroConfig, /shared-contracts/);

  const triage = fs.readFileSync(
    path.join(MOBILE_ROOT, 'native/core/application/TriageService.ts'),
    'utf8',
  );
  assert.match(triage, /normalized === 'skip'/);
  assert.match(triage, /normalized = 'dismiss'/);
  assert.match(triage, /normalized = 'answer'/);

  const teamScreen = fs.readFileSync(
    path.join(MOBILE_ROOT, 'ui/src/screens/TeamScreen.tsx'),
    'utf8',
  );
  assert.match(teamScreen, /threadId:\s*'new'/);

  const termDrawer = fs.readFileSync(
    path.join(MOBILE_ROOT, 'ui/src/screens/workspace-stage/MobileTerminalAndFilesDrawer.tsx'),
    'utf8',
  );
  assert.doesNotMatch(termDrawer, /setInterval/);
  assert.match(termDrawer, /while\s*\(!cancelled\)/);
  const seqIdx = termDrawer.indexOf('seqRef.current = res.nextSeq');
  const textIfIdx = termDrawer.indexOf('if (res.text)');
  assert.ok(seqIdx > 0 && textIfIdx > seqIdx, 'seqRef must advance before checking res.text');

  const rpc = fs.readFileSync(
    path.join(MOBILE_ROOT, 'native/core/infrastructure/CustosDirectRpcTransport.ts'),
    'utf8',
  );
  assert.match(rpc, /es\.onopen\s*=/);
});

test('Mobile 2.0 enforces Auto Model default, right-origin Spatial Stage, 1-level file tree + search/edit, and batch HITL', () => {
  const composer = fs.readFileSync(
    path.join(MOBILE_ROOT, 'ui/src/components/PowerComposer.tsx'),
    'utf8',
  );
  assert.match(composer, /Auto \(Host Default\)/);
  assert.doesNotMatch(composer, /setSelectedModel\(list\[0\]\.id\)/);

  const css = fs.readFileSync(path.join(MOBILE_ROOT, 'ui/src/styles/mobile.css'), 'utf8');
  assert.match(css, /transform-origin:\s*right center/);
  assert.match(css, /translateX\(calc\(-100%\s*\+\s*72px\)\)\s*scale\(0\.91\)/);

  const app = fs.readFileSync(path.join(MOBILE_ROOT, 'ui/src/App.tsx'), 'utf8');
  assert.match(app, /tab === 'ops' \? 'flex' : 'none'/);

  const scService = fs.readFileSync(
    path.join(MOBILE_ROOT, 'native/core/application/SourceControlService.ts'),
    'utf8',
  );
  assert.match(scService, /max_depth:\s*1/);
  assert.match(scService, /v1\.workspace\.files\.search/);
  assert.match(scService, /v1\.workspace\.files\.write/);
  assert.match(scService, /v1\.workspace\.git\.discard/);

  const fileDrawer = fs.readFileSync(
    path.join(MOBILE_ROOT, 'ui/src/screens/workspace-stage/MobileFileExplorerDrawer.tsx'),
    'utf8',
  );
  assert.match(fileDrawer, /Repo Search Matches/);
  assert.match(fileDrawer, /handleSaveEdit/);

  const triage = fs.readFileSync(
    path.join(MOBILE_ROOT, 'native/core/application/TriageService.ts'),
    'utf8',
  );
  assert.match(triage, /v1\.personas\.items\.batch_resolve/);

  const feed = fs.readFileSync(path.join(MOBILE_ROOT, 'ui/src/screens/FeedScreen.tsx'), 'utf8');
  assert.match(feed, /Approve All/);

  const checkedCodeFiles = [
    ...walkSourceFiles(path.join(MOBILE_ROOT, 'ui/src')),
    ...walkSourceFiles(path.join(MOBILE_ROOT, 'native/core')),
  ].filter((f) => /\.(ts|tsx|css)$/.test(f));
  for (const file of checkedCodeFiles) {
    const lineCount = fs.readFileSync(file, 'utf8').split('\n').length;
    assert.ok(
      lineCount <= 600,
      `${path.relative(ROOT, file)} exceeds 600 lines (${lineCount})`,
    );
  }
});

test('Mobile production dist bundle exists for custos-daemon mobile_bundle.rs', () => {
  assert.ok(fs.existsSync(path.join(MOBILE_ROOT, 'ui/dist/index.html')));
});
