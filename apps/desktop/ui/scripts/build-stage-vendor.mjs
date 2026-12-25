import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { rolldown } = require('rolldown');

const root = path.resolve(new URL('..', import.meta.url).pathname);
const outDir = path.join(root, 'public/stage-vendor');
fs.mkdirSync(outDir, { recursive: true });

// 1. Offline React + ReactDOM runtime (~68 KB gzip)
const reactEntry = '\0stage-react-entry';
const reactBundle = await rolldown({
  input: reactEntry,
  platform: 'browser',
  transform: { define: { 'process.env.NODE_ENV': '"production"' } },
  plugins: [
    {
      name: 'virtual-stage-react',
      resolveId: (id) => (id === reactEntry ? id : null),
      load: (id) =>
        id === reactEntry
          ? `import * as ReactAll from 'react';
             export { createRoot } from 'react-dom/client';
             export * from 'react/jsx-runtime';
             export * from 'react';
             export default ReactAll.default || ReactAll;`
          : null,
    },
  ],
});
await reactBundle.write({
  file: path.join(outDir, 'react-runtime.mjs'),
  format: 'esm',
  minify: true,
});
await reactBundle.close();

// 2. Minified local JSX/TSX transpiler (sucrase via rolldown for 100% offline compilation)
const tsEntry = '\0stage-ts-entry';
const tsBundle = await rolldown({
  input: tsEntry,
  platform: 'browser',
  plugins: [
    {
      name: 'virtual-stage-ts',
      resolveId: (id) => (id === tsEntry ? id : null),
      load: (id) =>
        id === tsEntry
          ? `import { transform as sucraseTransform } from 'sucrase';
             export function transform(src) {
               const out = sucraseTransform(src, {
                 transforms: ['typescript', 'jsx'],
                 jsxRuntime: 'automatic',
               });
               return { code: out.code };
             }`
          : null,
    },
  ],
});
await tsBundle.write({
  file: path.join(outDir, 'ts-compiler.mjs'),
  format: 'esm',
  minify: true,
});
await tsBundle.close();

// 3. Offline lucide-react bundle: real SVG geometry for core icons + safe fallback for unknown names
const dtsPath = path.join(root, 'node_modules/lucide-react/dist/lucide-react.d.ts');
const dtsTail = fs.existsSync(dtsPath) ? fs.readFileSync(dtsPath, 'utf8').slice(-200_000) : '';
const exportMatch = dtsTail.match(/\bexport\s*\{\s*([^}]+)\s*\};/);
const coreIcons = [
  'Activity', 'AlertCircle', 'AlertTriangle', 'ArrowRight', 'BarChart3', 'Check',
  'ChevronDown', 'ChevronLeft', 'ChevronRight', 'Code2', 'Copy', 'Download', 'FileText',
  'FlaskConical', 'GitBranch', 'Globe', 'Layers', 'Loader2', 'Mail', 'Pencil', 'Pin',
  'Plus', 'RefreshCw', 'Save', 'Search', 'Send', 'ShieldCheck', 'Sparkles', 'Table2', 'X',
];
const iconNames = new Set(coreIcons);
if (exportMatch) {
  for (const part of exportMatch[1].split(',')) {
    const alias = part.split(/\s+as\s+/i).pop()?.trim();
    if (alias && /^[A-Z][A-Za-z0-9]*$/.test(alias)) iconNames.add(alias);
  }
}
const toKebab = (name) => name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/([A-Za-z])([0-9]+)/g, '$1-$2').toLowerCase();
const iconNodes = {};
const lucideIconsDir = path.join(root, 'node_modules/lucide-react/dist/esm/icons');
for (const name of coreIcons) {
  const iconFile = path.join(lucideIconsDir, `${toKebab(name)}.mjs`);
  if (!fs.existsSync(iconFile)) continue;
  const src = fs.readFileSync(iconFile, 'utf8');
  const nodeMatch = src.match(/const __iconNode = (\[[\s\S]*?\]);/);
  if (nodeMatch) {
    try { iconNodes[name] = JSON.parse(nodeMatch[1]); } catch {}
  }
}
const realExports = coreIcons.filter((n) => iconNodes[n]).map((n) => `const ${n} = makeIcon(${JSON.stringify(iconNodes[n])});`);
const exportEntries = Array.from(iconNames).map((n) => (iconNodes[n] ? n : `FallbackIcon as ${n}`)).join(', ');
fs.writeFileSync(
  path.join(outDir, 'lucide-fallback.mjs'),
  `import React from 'react';
const makeIcon = (nodes) => ({ className = '', size = 16, ...rest }) =>
  React.createElement('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', className, ...rest },
    ...nodes.map(([tag, attrs], i) => React.createElement(tag, { ...attrs, key: attrs.key || i })));
const FallbackIcon = makeIcon([['rect', { x: 4, y: 4, width: 16, height: 16, rx: 3 }]]);
${realExports.join('\n')}
export { ${exportEntries} };
export default FallbackIcon;
`,
  'utf8',
);

// 4. Zero-dependency offline SVG Mermaid renderer (flowchart/graph TD|LR, sequenceDiagram, stateDiagram-v2)
// shortcut: handles core flow/sequence/state syntax offline without adding npm `mermaid`; upgrade if full Gantt/ER/C4 needed.
const mermaidSource = `let cfg = { theme: 'dark' };
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const stripLabel = (raw) => raw.trim().replace(/^[\\[\\(\\{\\|"']+|[\\]\\)\\}\\|"']+$/g, '').replace(/\\\\n/g, ' ').trim();
const parseNode = (token) => {
  const t = token.trim();
  const m = t.match(/^([A-Za-z0-9_.-]+)\\s*(\\[[\\s\\S]*\\]|\\([\\s\\S]*\\)|\\{[\\s\\S]*\\})?$/);
  if (!m) return { id: t, label: stripLabel(t) };
  return { id: m[1], label: m[2] ? stripLabel(m[2]) : m[1] };
};
function renderFlow(lines, horizontal, isDark) {
  const nodes = new Map();
  const edges = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('%%') || /^(flowchart|graph|subgraph|end|classDef|class|style|linkStyle)\\b/i.test(line)) continue;
    const em = line.match(/^(.+?)\\s*(?:-->|-.->|==>|---|->)\\s*(?:\\|([^|]+)\\|\\s*)?(.+)$/);
    if (em) {
      const from = parseNode(em[1]);
      const to = parseNode(em[3]);
      if (!nodes.has(from.id)) nodes.set(from.id, from);
      if (!nodes.has(to.id)) nodes.set(to.id, to);
      edges.push({ from: from.id, to: to.id, label: (em[2] || '').trim() });
    } else if (/^[A-Za-z0-9_.-]+\\s*[\\[\\(\\{]/.test(line)) {
      const n = parseNode(line);
      nodes.set(n.id, n);
    }
  }
  const list = Array.from(nodes.values());
  if (list.length === 0) throw new Error('No flowchart nodes parsed');
  const boxW = 168, boxH = 44, gapX = 56, gapY = 48, pad = 28;
  const cols = horizontal ? list.length : Math.min(3, Math.max(1, Math.ceil(Math.sqrt(list.length))));
  const rows = horizontal ? 1 : Math.ceil(list.length / cols);
  const pos = new Map();
  list.forEach((n, i) => {
    const c = horizontal ? i : i % cols;
    const r = horizontal ? 0 : Math.floor(i / cols);
    pos.set(n.id, { x: pad + c * (boxW + gapX), y: pad + r * (boxH + gapY) });
  });
  const W = pad * 2 + cols * boxW + Math.max(0, cols - 1) * gapX;
  const H = pad * 2 + rows * boxH + Math.max(0, rows - 1) * gapY;
  const fill = isDark ? '#1d1c1b' : '#ffffff';
  const stroke = isDark ? 'rgba(242,240,236,0.28)' : 'rgba(20,20,19,0.22)';
  const fg = isDark ? '#f2f0ec' : '#141413';
  const edgeCol = isDark ? '#8c8880' : '#5f5e59';
  const edgeSvg = edges.map((e) => {
    const a = pos.get(e.from), b = pos.get(e.to);
    if (!a || !b) return '';
    const x1 = horizontal ? a.x + boxW : a.x + boxW / 2;
    const y1 = horizontal ? a.y + boxH / 2 : a.y + boxH;
    const x2 = horizontal ? b.x : b.x + boxW / 2;
    const y2 = horizontal ? b.y + boxH / 2 : b.y;
    const lbl = e.label ? \`<text x="\${(x1+x2)/2}" y="\${(y1+y2)/2-6}" text-anchor="middle" font-size="10" fill="\${edgeCol}">\${esc(e.label)}</text>\` : '';
    return \`<line x1="\${x1}" y1="\${y1}" x2="\${x2}" y2="\${y2}" stroke="\${edgeCol}" stroke-width="1.5" marker-end="url(#mmd-arrow)"/>\${lbl}\`;
  }).join('');
  const nodeSvg = list.map((n) => {
    const p = pos.get(n.id);
    const label = n.label.length > 22 ? n.label.slice(0, 21) + '…' : n.label;
    return \`<g><rect x="\${p.x}" y="\${p.y}" width="\${boxW}" height="\${boxH}" rx="8" fill="\${fill}" stroke="\${stroke}" stroke-width="1.25"/><text x="\${p.x+boxW/2}" y="\${p.y+boxH/2+4}" text-anchor="middle" font-size="12" font-weight="500" fill="\${fg}">\${esc(label)}</text></g>\`;
  }).join('');
  return \`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 \${W} \${H}" width="\${W}" height="\${H}"><defs><marker id="mmd-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="\${edgeCol}"/></marker></defs>\${edgeSvg}\${nodeSvg}</svg>\`;
}
function renderSequence(lines, isDark) {
  const actors = [];
  const addActor = (a) => { const id = a.trim(); if (id && !actors.includes(id)) actors.push(id); };
  const msgs = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('%%') || /^sequenceDiagram/i.test(line)) continue;
    const pm = line.match(/^(?:participant|actor)\\s+([A-Za-z0-9_.-]+)/i);
    if (pm) { addActor(pm[1]); continue; }
    const mm = line.match(/^([A-Za-z0-9_.-]+)\\s*[-=.]+>+\\s*([A-Za-z0-9_.-]+)\\s*:\\s*(.*)$/);
    if (mm) { addActor(mm[1]); addActor(mm[2]); msgs.push({ from: mm[1], to: mm[2], text: mm[3].trim() }); }
  }
  if (actors.length === 0) throw new Error('No sequence participants parsed');
  const colW = 148, rowH = 38, pad = 28;
  const W = pad * 2 + actors.length * colW;
  const H = pad * 2 + 48 + Math.max(1, msgs.length) * rowH;
  const fill = isDark ? '#1d1c1b' : '#ffffff';
  const stroke = isDark ? 'rgba(242,240,236,0.28)' : 'rgba(20,20,19,0.22)';
  const fg = isDark ? '#f2f0ec' : '#141413';
  const edgeCol = isDark ? '#8c8880' : '#5f5e59';
  const cx = (id) => pad + actors.indexOf(id) * colW + colW / 2;
  const life = actors.map((a) => {
    const x = cx(a);
    return \`<line x1="\${x}" y1="\${pad+34}" x2="\${x}" y2="\${H-pad}" stroke="\${stroke}" stroke-dasharray="4 4"/><rect x="\${x-54}" y="\${pad}" width="108" height="32" rx="6" fill="\${fill}" stroke="\${stroke}"/><text x="\${x}" y="\${pad+20}" text-anchor="middle" font-size="11.5" font-weight="600" fill="\${fg}">\${esc(a)}</text>\`;
  }).join('');
  const arrows = msgs.map((m, i) => {
    const y = pad + 60 + i * rowH, x1 = cx(m.from), x2 = cx(m.to);
    const label = m.text.length > 28 ? m.text.slice(0, 27) + '…' : m.text;
    return \`<line x1="\${x1}" y1="\${y}" x2="\${x2}" y2="\${y}" stroke="\${edgeCol}" stroke-width="1.4" marker-end="url(#seq-arrow)"/><text x="\${(x1+x2)/2}" y="\${y-6}" text-anchor="middle" font-size="10.5" fill="\${fg}">\${esc(label)}</text>\`;
  }).join('');
  return \`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 \${W} \${H}" width="\${W}" height="\${H}"><defs><marker id="seq-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="\${edgeCol}"/></marker></defs>\${life}\${arrows}</svg>\`;
}
const mermaid = {
  initialize(opts = {}) { cfg = { ...cfg, ...opts }; },
  async render(_id, definition) {
    const lines = String(definition || '').split(/\\r?\\n/);
    const first = (lines.find((l) => l.trim() && !l.trim().startsWith('%%')) || '').trim();
    const isDark = cfg.theme === 'dark';
    if (/^sequenceDiagram/i.test(first)) return { svg: renderSequence(lines, isDark) };
    const horizontal = /^(flowchart|graph)\\s+(LR|RL)\\b/i.test(first) || /^stateDiagram/i.test(first);
    return { svg: renderFlow(lines, horizontal, isDark) };
  },
};
export default mermaid;
export { mermaid };
`;
fs.writeFileSync(path.join(outDir, 'mermaid.mjs'), mermaidSource, 'utf8');

for (const name of ['react-runtime.mjs', 'ts-compiler.mjs', 'lucide-fallback.mjs', 'mermaid.mjs']) {
  const sizeKb = (fs.statSync(path.join(outDir, name)).size / 1024).toFixed(1);
  console.log(`Built public/stage-vendor/${name} (${sizeKb} KB)`);
}
