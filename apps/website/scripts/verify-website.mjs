import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const websiteRoot = path.resolve(__dirname, '..');
const srcRoot = path.join(websiteRoot, 'src');
const localesRoot = path.join(srcRoot, 'i18n/locales');
const mascotsRoot = path.join(websiteRoot, 'public/mascots');
const providersRoot = path.join(websiteRoot, 'public/providers');
const clipsRoot = path.join(websiteRoot, 'public/clips');
const indexHtmlPath = path.join(websiteRoot, 'index.html');
const themeCssPath = path.join(srcRoot, 'styles/theme.css');
const effectsCssPath = path.join(srcRoot, 'styles/effects.css');
const topicCatalogPath = path.join(srcRoot, 'data/topicCatalog.ts');
const clipStagePath = path.join(srcRoot, 'components/showcase/LoopingClipStage.tsx');
const syncDocsScriptPath = path.join(websiteRoot, 'scripts/sync-docs.mjs');

function walkFiles(dir, exts) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, exts));
    } else if (!exts || exts.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

// 1. Verify <= 520 LOC ceiling, zero cold dark-tech hexes, zero dusk theme selectors, and zero emojis across src/
const codeFiles = walkFiles(srcRoot, ['.ts', '.tsx', '.css']);
assert.ok(codeFiles.length >= 24, 'Expected modular website source tree');

for (const file of codeFiles) {
  const content = fs.readFileSync(file, 'utf8');
  const lines = content.split(/\r?\n/).length;
  const rel = path.relative(websiteRoot, file);
  const lower = content.toLowerCase();

  assert.ok(lines <= 520, `File ${rel} exceeds 520-line ceiling (${lines} lines)`);
  assert.ok(!lower.includes('#05070c'), `Cold dark-tech hex #05070c found in ${rel}`);
  assert.ok(!lower.includes('#0b101b'), `Cold dark-tech hex #0b101b found in ${rel}`);
  assert.ok(!lower.includes('data-theme="dusk"'), `Forbidden dusk theme selector found in ${rel}`);
  assert.ok(!content.includes('localhost:4175'), `Stale port :4175 found in ${rel}`);

  const pictographs = (content.match(/\p{Extended_Pictographic}/gu) ?? []).filter(
    (ch) => ch !== '©'
  );
  assert.equal(
    pictographs.length,
    0,
    `Expected zero emojis in ${rel}, found: ${pictographs.join(' ')}`
  );
}

// 2. Verify strictly 2 themes (:root Day + html[data-theme="studio"]) and zero data-theme="dusk"
const indexHtml = fs.readFileSync(indexHtmlPath, 'utf8');
assert.ok(
  !indexHtml.toLowerCase().includes('data-theme="dusk"'),
  'Forbidden data-theme="dusk" found in index.html'
);

const themeCss = fs.readFileSync(themeCssPath, 'utf8');
assert.ok(themeCss.includes(':root'), 'Expected :root Day theme tokens in src/styles/theme.css');
assert.ok(
  themeCss.includes('html[data-theme="studio"]'),
  'Expected html[data-theme="studio"] Studio theme tokens in src/styles/theme.css'
);
assert.ok(
  !themeCss.includes('data-theme="dusk"'),
  'Expected zero data-theme="dusk" blocks in src/styles/theme.css'
);
assert.ok(
  themeCss.includes('.custos-btn-primary') &&
    themeCss.includes('.custos-btn-secondary') &&
    themeCss.includes('.custos-btn-sm') &&
    themeCss.includes('.custos-ctl-pill'),
  'Expected standardized symmetric button & control classes in src/styles/theme.css'
);

assert.ok(
  fs.existsSync(effectsCssPath),
  'Expected src/styles/effects.css for 60fps interactive visual effects'
);
const effectsCss = fs.readFileSync(effectsCssPath, 'utf8');
assert.ok(
  effectsCss.includes('prefers-reduced-motion: reduce'),
  'Expected prefers-reduced-motion accessibility guard in src/styles/effects.css'
);

// 3. Verify all 4 locale files (vi.ts, en.ts, de.ts, zh.ts) exist
const REQUIRED_LOCALES = ['vi.ts', 'en.ts', 'de.ts', 'zh.ts'];
for (const locFile of REQUIRED_LOCALES) {
  assert.ok(
    fs.existsSync(path.join(localesRoot, locFile)),
    `Missing required locale dictionary: src/i18n/locales/${locFile}`
  );
}

// 4. Verify zero unreferenced files across src/
const RESOLVE_EXTS = ['', '.ts', '.tsx', '.css', '.json'];

function resolveLocalImport(fromFile, spec) {
  if (!spec.startsWith('.')) return null;
  const base = path.resolve(path.dirname(fromFile), spec);
  for (const ext of RESOLVE_EXTS) {
    const candidate = `${base}${ext}`;
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
}

function extractRelativeSpecs(content) {
  const specs = [];
  const patterns = [
    /\bfrom\s+['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\bimport\s+['"]([^'"]+)['"]/g,
    /@import\s+['"]([^'"]+)['"]/g,
  ];
  for (const regex of patterns) {
    let match;
    while ((match = regex.exec(content)) !== null) {
      specs.push(match[1]);
    }
  }
  return specs;
}

const allSrcFiles = walkFiles(srcRoot, ['.ts', '.tsx', '.css', '.json']);
const reachable = new Set();
const queue = [path.join(srcRoot, 'main.tsx')];

if (fs.existsSync(syncDocsScriptPath)) {
  const syncSrc = fs.readFileSync(syncDocsScriptPath, 'utf8');
  if (syncSrc.includes('src/data/generatedDocs.ts')) {
    const genTs = path.join(srcRoot, 'data/generatedDocs.ts');
    if (fs.existsSync(genTs)) queue.push(genTs);
  }
}

while (queue.length > 0) {
  const current = queue.pop();
  if (!current || reachable.has(current)) continue;
  reachable.add(current);
  if (current.endsWith('.json')) continue;

  const content = fs.readFileSync(current, 'utf8');
  for (const spec of extractRelativeSpecs(content)) {
    const resolved = resolveLocalImport(current, spec);
    if (resolved && !reachable.has(resolved)) {
      queue.push(resolved);
    }
  }
}

const unreferenced = allSrcFiles
  .filter((file) => !reachable.has(file))
  .map((file) => path.relative(websiteRoot, file));

assert.equal(
  unreferenced.length,
  0,
  `Expected zero unreferenced files in src/, found: ${unreferenced.join(', ')}`
);

// 5. Verify strictly one-way dependency (topicCatalog.ts must never import/re-export hubAddons)
const topicCatalogSrc = fs.readFileSync(topicCatalogPath, 'utf8');
assert.ok(
  !topicCatalogSrc.includes('hubAddons'),
  'Circular import hazard: topicCatalog.ts must never import or re-export hubAddons'
);

// 6. Verify zero developer debug strings in customer-facing LoopingClipStage.tsx
const clipStageSrc = fs.readFileSync(clipStagePath, 'utf8');
assert.ok(
  clipStageSrc.includes('data-clip-slot={clip.slotId}') &&
    !clipStageSrc.includes('title={clip.dropInFile}'),
  'Expected data-clip-slot and no leaked dropInFile tooltip on LoopingClipStage outer wrapper'
);
for (const forbidden of [
  '16:10 • 60FPS SLOT',
  '9:19.5 • MOBILE SLOT',
  'Khung chờ video sản phẩm thật',
  'Reserved for real product loop',
  '>{clip.dropInFile}<',
]) {
  assert.ok(
    !clipStageSrc.includes(forbidden),
    `Developer debug string "${forbidden}" must not render visibly in LoopingClipStage.tsx`
  );
}

// 7. Verify all 24 looping product showcase MP4 clips exist in public/clips/
const EXPECTED_CLIP_SLOTS = [
  'hero-overview',
  'room-work',
  'room-team',
  'room-supervision',
  'studio-command-palette',
  'setup-hibernation-ai',
  'copilot-outbox',
  'copilot-memory',
  'copilot-routines',
  'coding-worktree',
  'coding-race',
  'coding-diff-test',
  'research-citations',
  'research-notebook',
  'research-synthesis',
  'quant-alpha-studio',
  'quant-backtest',
  'quant-risk-pbo',
  'quant-killswitch',
  'team-boss-plan',
  'team-custom-bot',
  'team-group-room',
  'team-approval-gate',
  'mobile-qr-remote',
];
assert.ok(fs.existsSync(clipsRoot), 'Expected public/clips/ directory to exist');
for (const slot of EXPECTED_CLIP_SLOTS) {
  const mp4Path = path.join(clipsRoot, `${slot}.mp4`);
  assert.ok(fs.existsSync(mp4Path), `Missing looping showcase clip: public/clips/${slot}.mp4`);
  assert.ok(fs.statSync(mp4Path).size > 8192, `Showcase clip too small: public/clips/${slot}.mp4`);
}

// 8. Verify all 19 real Custos mascot assets & 5 provider logos exist
const REQUIRED_MASCOTS = [
  'custos-owl.png',
  'owl-copilot.png',
  'owl-coding.png',
  'owl-research.png',
  'owl-quant.png',
  'snowy-owl.webp',
  'barn-owl.webp',
  'sage-owl.webp',
  'amethyst-owl.webp',
  'amber-owl.webp',
  'blossom-owl.webp',
  'red-fox.webp',
  'arctic-fox.webp',
  'red-panda.webp',
  'moon-cat.webp',
  'cloud-bunny.webp',
  'pine-bear.webp',
  'star-shiba.webp',
  'favicon.png',
];

for (const mascot of REQUIRED_MASCOTS) {
  assert.ok(
    fs.existsSync(path.join(mascotsRoot, mascot)),
    `Missing required mascot asset: public/mascots/${mascot}`
  );
}

const REQUIRED_PROVIDERS = [
  'anthropic.jpg',
  'openai.jpg',
  'gemini.jpg',
  'deepseek.jpg',
  'github-copilot.jpg',
];

for (const provider of REQUIRED_PROVIDERS) {
  assert.ok(
    fs.existsSync(path.join(providersRoot, provider)),
    `Missing required provider logo: public/providers/${provider}`
  );
}

console.log(
  `[verify-website] OK: ${codeFiles.length} source files <= 520 LOC, 2 themes (:root Day + Studio) verified, 4 locales (vi/en/de/zh) verified, 0 unreferenced files, 0 emojis, 0 debug strings, ${EXPECTED_CLIP_SLOTS.length} looping MP4 clips verified, ${REQUIRED_MASCOTS.length} mascots + ${REQUIRED_PROVIDERS.length} providers verified.`
);
