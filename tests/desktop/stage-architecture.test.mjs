import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';

const ROOT = path.resolve(new URL('../..', import.meta.url).pathname);
const UI_SRC = path.join(ROOT, 'apps/desktop/ui/src');
const require = createRequire(path.join(ROOT, 'apps/desktop/ui/package.json'));
const ts = require('typescript');

function walkFiles(dir, exts) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full, exts));
    else if (exts.some((ext) => entry.name.endsWith(ext))) out.push(full);
  }
  return out;
}

function loadTsModule(relPath) {
  const full = path.join(UI_SRC, relPath);
  const src = fs.readFileSync(full, 'utf8');
  const transpiled = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(transpiled, {
    exports: mod.exports,
    module: mod,
    require: (id) => {
      if (id.startsWith('@/')) return {};
      return {};
    },
  });
  return mod.exports;
}

test('L1: Stage spine never imports workbench pod modules', () => {
  const stageFiles = walkFiles(path.join(UI_SRC, 'components/stage'), ['.ts', '.tsx']);
  assert.ok(stageFiles.length > 0, 'StageRegistry.ts must exist');
  for (const file of stageFiles) {
    const content = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(
      content,
      /from\s+['"][^'"]*workbenches\/(assistant|coding|research|quant|copilot|engineering)/,
      `${path.relative(ROOT, file)} must not import workbench pods (Law L1)`,
    );
  }

  const sharedCapFiles = walkFiles(path.join(ROOT, 'apps/daemon/src/application/shared_capabilities'), ['.rs']);
  for (const file of sharedCapFiles) {
    const content = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(
      content,
      /custos_workbench_/,
      `${path.relative(ROOT, file)} must remain domain-blind (Law L1)`,
    );
  }
});

test('L6: per-pod stage contributions never reference forbidden live-trading or outbox-dispatch APIs', () => {
  const wbRoot = path.join(UI_SRC, 'components/workbenches');
  const forbiddenRe =
    /\b(approveQuantOrder|createQuantOrders|closeQuantPosition|triggerQuantKillSwitch|approveOutbox|dispatchOutbox|rejectOutbox)\b/;
  for (const pod of ['assistant', 'coding', 'research', 'quant']) {
    for (const ext of ['.ts', '.tsx']) {
      const candidate = path.join(wbRoot, pod, `stage${ext}`);
      if (fs.existsSync(candidate)) {
        const content = fs.readFileSync(candidate, 'utf8');
        assert.doesNotMatch(
          content,
          forbiddenRe,
          `${path.relative(ROOT, candidate)} contains a forbidden live action`,
        );
      }
    }
  }
});

test('StageRegistry resolves domains, enforces risk levels, and degrades cleanly when a pod is disabled', () => {
  const { StageRegistry } = loadTsModule('components/stage/StageRegistry.ts');
  const reg = new StageRegistry();

  assert.throws(
    () =>
      reg.register({
        workbenchId: 'quant',
        domains: [],
        actions: [
          {
            id: 'illegal',
            label: 'Illegal',
            appliesTo: ['*'],
            risk: 'auto',
            summary: () => 'x',
            run: async () => {},
          },
        ],
      }),
    /disallowed risk/,
  );

  reg.register({
    workbenchId: 'quant',
    domains: [{ domain: 'quant.tearsheet', label: 'Tearsheet', icon: () => null }],
    actions: [
      {
        id: 'run_backtest',
        label: 'Run Backtest',
        appliesTo: ['quant.tearsheet'],
        risk: 'confirm',
        summary: () => 'Run backtest',
        run: async () => {},
      },
    ],
    primaryAction: () => 'run_backtest',
  });

  const artifact = {
    key: 'ts-1:v1',
    artifactId: 'ts-1',
    title: 'BTC Tearsheet',
    kind: 'markdown',
    domain: 'quant.tearsheet',
    content: '# Tearsheet',
    version: 1,
    source: 'version',
    workbenchId: 'quant',
  };

  assert.equal(reg.resolveDomain('quant.tearsheet', ['quant'])?.workbenchId, 'quant');
  // Law L4: uninstalled/disabled pod returns null domain renderer cleanly
  assert.equal(reg.resolveDomain('quant.tearsheet', ['coding']), null);

  const actionsEnabled = reg.resolveActions(artifact, ['quant']);
  assert.equal(actionsEnabled.length, 1);
  assert.equal(actionsEnabled[0].locked, false);

  const actionsDisabled = reg.resolveActions(artifact, ['coding']);
  assert.equal(actionsDisabled.length, 1);
  assert.equal(actionsDisabled[0].locked, true);
  assert.equal(reg.resolvePrimaryActionId(artifact), 'run_backtest');
});

test('P1b: extractRawArtifactsFromTurn handles uiSurfaces, persistedArtifacts, csv, and diff', () => {
  const { extractRawArtifactsFromTurn, buildArtifactCatalog } = loadTsModule(
    'components/chat/artifacts/artifactTypes.ts',
  );
  const raw = extractRawArtifactsFromTurn({
    turnKey: 'turn-1',
    uiSurfaces: [
      {
        payload: {
          surface_type: 'artifact',
          artifact_id: 'tbl-1',
          title: 'Metrics CSV',
          kind: 'csv',
          domain: 'quant.backtest_csv',
          content: 'ticker,sharpe\nBTC,2.1',
        },
      },
    ],
    persistedArtifacts: [
      {
        artifact_id: 'tbl-1',
        title: 'Duplicate lower priority',
        kind: 'markdown',
        content: 'should not overwrite uiSurfaces',
      },
      {
        artifact_id: 'patch-1',
        title: 'Fix bug diff',
        kind: 'diff',
        domain: 'coding.patch',
        content: '--- a/x.ts\n+++ b/x.ts\n@@ -1 +1 @@\n-a\n+b',
      },
    ],
  });
  assert.equal(raw.length, 2);
  assert.equal(raw[0].kind, 'csv');
  assert.equal(raw[0].domain, 'quant.backtest_csv');
  assert.equal(raw[1].kind, 'diff');
  assert.equal(raw[1].domain, 'coding.patch');

  const catalog = buildArtifactCatalog([{ turnKey: 'turn-1', items: raw }]);
  assert.equal(catalog.all.length, 2);
  assert.equal(catalog.all[0].key, 'tbl-1:v1');

  const paneSrc = fs.readFileSync(path.join(UI_SRC, 'components/chat/artifacts/useArtifactPane.ts'), 'utf8');
  assert.match(paneSrc, /msg\.text \?\? msg\.content \?\? ''/);
  assert.match(paneSrc, /persistedArtifacts: msg\.persistedArtifacts/);
});

test('P2: placement.ts uses 2-Surface contract (canvas on >=1024, zen on <1024 or narrow collapsed center)', () => {
  const { resolveStagePlacement, pickStageCanvasGroupId } = loadTsModule('components/stage/placement.ts');
  assert.equal(
    resolveStagePlacement({ viewportWidth: 960, splitOpen: false, canvasGroupCount: 1 }),
    'zen',
  );
  assert.equal(
    resolveStagePlacement({ viewportWidth: 1280, availableCenterWidth: 780, leftSidebarOpen: false, splitOpen: true, canvasGroupCount: 2 }),
    'zen',
  );
  assert.equal(
    resolveStagePlacement({ viewportWidth: 1440, splitOpen: true, canvasGroupCount: 2 }),
    'canvas',
  );
  assert.equal(
    resolveStagePlacement({ viewportWidth: 1080, splitOpen: false, canvasGroupCount: 1 }),
    'canvas',
  );
  assert.equal(
    pickStageCanvasGroupId([
      { id: 'g1', activeTabId: 't1', tabs: [{ id: 't1', type: 'conversation' }] },
      { id: 'g2', activeTabId: 't2', tabs: [{ id: 't2', type: 'files' }] },
    ]),
    'g2',
  );
});

test('P3: all 4 pods ship stage.tsx wired via contribution.ts without L1 or L6 violations', () => {
  const { StageRegistry } = loadTsModule('components/stage/StageRegistry.ts');
  assert.ok(StageRegistry);
  for (const pod of ['assistant', 'coding', 'research', 'quant']) {
    const stagePath = path.join(UI_SRC, `components/workbenches/${pod}/stage.tsx`);
    assert.ok(fs.existsSync(stagePath), `Missing ${stagePath}`);
    const contribPath = path.join(UI_SRC, `components/workbenches/${pod}/contribution.ts`);
    const contribSrc = fs.readFileSync(contribPath, 'utf8');
    assert.match(contribSrc, /loadStage:\s*\(\)\s*=>\s*import\(['"]\.\/stage['"]\)/);
  }
  const registerSrc = fs.readFileSync(path.join(UI_SRC, 'components/workbenches/registerStagePods.ts'), 'utf8');
  assert.match(registerSrc, /stageRegistry\.register/);
});

test('P4: stageBridge validates strict message schemas, blocks invalid actions, and enforces confirm', () => {
  const { parseStageBridgeMessage } = loadTsModule('components/stage/stageBridge.ts');
  const plain = (v) => (v === null ? null : JSON.parse(JSON.stringify(v)));
  assert.equal(parseStageBridgeMessage(null), null);
  assert.equal(parseStageBridgeMessage({ method: 'custos/requestAction', params: { actionId: '' } }), null);
  assert.equal(parseStageBridgeMessage({ method: 'custos/storage.get', params: { key: 'k' } }), null); // missing id

  assert.deepEqual(
    plain(parseStageBridgeMessage({ method: 'custos/error', params: { message: 'boom' } })),
    { kind: 'error', message: 'boom' },
  );
  assert.deepEqual(
    plain(parseStageBridgeMessage({ method: 'custos/requestAction', params: { actionId: 'save_draft', input: { x: 1 } } })),
    { kind: 'requestAction', actionId: 'save_draft', input: { x: 1 } },
  );
  assert.deepEqual(
    plain(parseStageBridgeMessage({ id: 'req-1', method: 'custos/storage.get', params: { key: 'filters' } })),
    { kind: 'storage.get', id: 'req-1', key: 'filters' },
  );
  assert.deepEqual(
    plain(parseStageBridgeMessage({ method: 'custos/selectElement', params: { tag: 'BUTTON', selector: '#save-btn', text: 'Save' } })),
    { kind: 'selectElement', tag: 'button', selector: '#save-btn', text: 'Save' },
  );
});

test('P5: offline local-first stage-vendor runtime exists and React sandbox prefers local bundles', () => {
  const vendorDir = path.join(ROOT, 'apps/desktop/ui/public/stage-vendor');
  for (const name of ['react-runtime.mjs', 'ts-compiler.mjs', 'lucide-fallback.mjs']) {
    const file = path.join(vendorDir, name);
    assert.ok(fs.existsSync(file), `Missing offline vendor bundle ${name}`);
    assert.ok(fs.statSync(file).size > 200, `${name} unexpectedly empty`);
  }
  const { buildSandboxedReactDoc } = loadTsModule('components/chat/artifacts/artifactSandboxDocs.ts');
  const html = buildSandboxedReactDoc('export default function App() { return <div>hi</div>; }', true);
  assert.match(html, /sandbox|importmap/);
  const docsSrc = fs.readFileSync(path.join(UI_SRC, 'components/chat/artifacts/artifactSandboxDocs.ts'), 'utf8');
  assert.match(docsSrc, /\/stage-vendor\/react-runtime\.mjs/);
  assert.match(docsSrc, /\/stage-vendor\/ts-compiler\.mjs/);
  assert.match(docsSrc, /\/stage-vendor\/lucide-fallback\.mjs/);

  const { extractRawArtifactsFromTurn } = loadTsModule('components/chat/artifacts/artifactTypes.ts');
  const slim = extractRawArtifactsFromTurn({
    turnKey: 't-slim',
    persistedArtifacts: [
      { artifact_id: 'cas-only-1', title: 'CAS Artifact', kind: 'react', cas_sha256: 'a'.repeat(64), version: 2 },
    ],
  });
  assert.equal(slim.length, 1);
  assert.equal(slim[0].artifactId, 'cas-only-1');
  assert.equal(slim[0].casSha256, 'a'.repeat(64));

  const stageCtxSrc = fs.readFileSync(path.join(UI_SRC, 'components/stage/StageContext.tsx'), 'utf8');
  assert.match(stageCtxSrc, /bridgesRef = useRef<Map<symbol, StageScopeBridge>>/);
  assert.match(stageCtxSrc, /subscribeGlobalEvents/);
});

test('P6: Rust WorkbenchModule::artifact_domains matches UI stage.tsx domains 1:1', () => {
  for (const pod of ['assistant', 'coding', 'research', 'quant']) {
    const rustSrc = fs.readFileSync(path.join(ROOT, `workbenches/${pod}/src/lib.rs`), 'utf8');
    const rustBlockMatch = rustSrc.match(/fn artifact_domains\(&self\)[^}]*&\[([\s\S]*?)\]/);
    assert.ok(rustBlockMatch, `Missing artifact_domains() in workbenches/${pod}/src/lib.rs`);
    const rustDomains = [...rustBlockMatch[1].matchAll(/"([a-z0-9_.]+)"/g)].map((m) => m[1]).sort();

    const uiSrc = fs.readFileSync(path.join(UI_SRC, `components/workbenches/${pod}/stage.tsx`), 'utf8');
    const uiDomainsBlock = uiSrc.match(/domains:\s*\[([\s\S]*?)\n\s*\],/);
    assert.ok(uiDomainsBlock, `Missing domains array in workbenches/${pod}/stage.tsx`);
    const uiDomains = [...uiDomainsBlock[1].matchAll(/domain:\s*['"]([a-z0-9_.]+)['"]/g)]
      .map((m) => m[1])
      .sort();

    assert.deepEqual(
      rustDomains,
      uiDomains,
      `artifact_domains mismatch between Rust and UI stage.tsx for pod '${pod}'`,
    );
  }
});
