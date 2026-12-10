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

// 3. Offline lucide-react fallback covering every exported icon name from lucide-react
const dtsPath = path.join(root, 'node_modules/lucide-react/dist/lucide-react.d.ts');
const dtsTail = fs.existsSync(dtsPath) ? fs.readFileSync(dtsPath, 'utf8').slice(-200_000) : '';
const exportMatch = dtsTail.match(/\bexport\s*\{\s*([^}]+)\s*\};/);
const iconNames = new Set([
  'Activity', 'AlertCircle', 'AlertTriangle', 'ArrowRight', 'BarChart3', 'Check',
  'ChevronDown', 'ChevronLeft', 'ChevronRight', 'Code2', 'Copy', 'Download', 'FileText',
  'FlaskConical', 'GitBranch', 'Globe', 'Layers', 'Loader2', 'Mail', 'Pencil', 'Pin',
  'Plus', 'RefreshCw', 'Save', 'Search', 'Send', 'ShieldCheck', 'Sparkles', 'Table2', 'X',
]);
if (exportMatch) {
  for (const part of exportMatch[1].split(',')) {
    const alias = part.split(/\s+as\s+/i).pop()?.trim();
    if (alias && /^[A-Z][A-Za-z0-9]*$/.test(alias)) iconNames.add(alias);
  }
}
const exportList = Array.from(iconNames).map((n) => `Icon as ${n}`).join(', ');
fs.writeFileSync(
  path.join(outDir, 'lucide-fallback.mjs'),
  `import React from 'react';
const Icon = ({ className = '', size = 16, ...rest }) =>
  React.createElement('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', className, ...rest },
    React.createElement('circle', { cx: 12, cy: 12, r: 9 }));
export { ${exportList} };
export default Icon;
`,
  'utf8',
);

for (const name of ['react-runtime.mjs', 'ts-compiler.mjs', 'lucide-fallback.mjs']) {
  const sizeKb = (fs.statSync(path.join(outDir, name)).size / 1024).toFixed(1);
  console.log(`Built public/stage-vendor/${name} (${sizeKb} KB)`);
}
