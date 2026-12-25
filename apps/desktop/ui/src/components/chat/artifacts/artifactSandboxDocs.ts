import { STAGE_BRIDGE_IFRAME_SCRIPT } from '@/components/stage/stageBridge';

const HOST_THEME_VAR_NAMES = [
  '--color-canvas',
  '--color-surface-0',
  '--color-surface-1',
  '--color-surface-2',
  '--color-fg-default',
  '--color-fg-editor',
  '--color-fg-muted',
  '--color-fg-subtle',
  '--color-border-subtle',
  '--color-workbench-accent',
  '--chart-1',
  '--chart-2',
  '--chart-3',
  '--chart-4',
  '--chart-5',
  '--chart-6',
];

export function readHostThemeTokens(): Record<string, string> {
  const tokens: Record<string, string> = {};
  if (typeof document === 'undefined' || typeof getComputedStyle !== 'function') return tokens;
  const computed = getComputedStyle(document.documentElement);
  for (const name of HOST_THEME_VAR_NAMES) {
    const val = computed.getPropertyValue(name).trim();
    if (val) tokens[name] = val;
  }
  return tokens;
}

export function detectHostDarkTheme(): boolean {
  if (typeof document === 'undefined') return true;
  const root = document.documentElement;
  const themeAttr = root.getAttribute('data-theme') || root.getAttribute('data-color-mode') || '';
  if (themeAttr.toLowerCase().includes('light')) return false;
  if (themeAttr.toLowerCase().includes('dark') || root.classList.contains('dark')) return true;
  if (root.classList.contains('light')) return false;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true;
}

function buildThemeStyle(isDark: boolean): string {
  const hostTokens = readHostThemeTokens();
  const bg = hostTokens['--color-canvas'] || (isDark ? '#111214' : '#f8f9fb');
  const surface = hostTokens['--color-surface-1'] || (isDark ? '#181a1f' : '#ffffff');
  const fg = hostTokens['--color-fg-editor'] || hostTokens['--color-fg-default'] || (isDark ? '#e6e8ec' : '#141619');
  const muted = hostTokens['--color-fg-muted'] || (isDark ? '#8b929e' : '#5f6672');
  const border = hostTokens['--color-border-subtle'] || (isDark ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.12)');
  const accent = hostTokens['--color-workbench-accent'] || (isDark ? '#f59e0b' : '#059669');
  const hostCss = Object.entries(hostTokens)
    .map(([k, v]) => `${k}:${v};`)
    .join('');
  return `<style>
:root{color-scheme:${isDark ? 'dark' : 'light'};--bg-canvas:${bg};--bg-surface:${surface};--fg-primary:${fg};--fg-muted:${muted};--border:${border};--accent:${accent};${hostCss}}
*{box-sizing:border-box;}
body{margin:0;padding:16px;font-family:-apple-system,BlinkMacSystemFont,'Inter',sans-serif;background:var(--bg-canvas);color:var(--fg-primary);line-height:1.55;}
</style>`;
}

const ERROR_BRIDGE_SCRIPT = STAGE_BRIDGE_IFRAME_SCRIPT;

function buildSandboxCspMeta(vendorOrigin: string): string {
  const scriptOrigins = vendorOrigin ? ` ${vendorOrigin}` : '';
  return `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; connect-src 'none'; img-src data: blob:; font-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline' 'unsafe-eval' blob:${scriptOrigins};">`;
}

export function buildSandboxedHtmlDoc(rawHtml: string, isDark: boolean): string {
  const themeStyle = buildThemeStyle(isDark);
  const cspMeta = buildSandboxCspMeta('');
  if (/<html[\s>]/i.test(rawHtml) || /<!doctype/i.test(rawHtml)) {
    if (/<head[\s>]/i.test(rawHtml)) {
      return rawHtml.replace(/<head([^>]*)>/i, `<head$1>${cspMeta}${themeStyle}${ERROR_BRIDGE_SCRIPT}`);
    }
    return `${cspMeta}${themeStyle}${ERROR_BRIDGE_SCRIPT}${rawHtml}`;
  }
  return `<!doctype html><html class="${isDark ? 'dark' : 'light'}"><head><meta charset="utf-8"/>${cspMeta}${themeStyle}${ERROR_BRIDGE_SCRIPT}</head><body>${rawHtml}</body></html>`;
}

function resolveVendorOrigin(): string {
  if (typeof window === 'undefined') return '';
  const origin = window.location?.origin || '';
  return /^https?:|^tauri:/i.test(origin) ? origin : '';
}

const OFFLINE_UTILITY_STYLE = `<style>
.flex{display:flex;}.inline-flex{display:inline-flex;}.grid{display:grid;}.flex-col{flex-direction:column;}.flex-row{flex-direction:row;}.flex-wrap{flex-wrap:wrap;}.flex-1{flex:1 1 0%;}.shrink-0{flex-shrink:0;}
.grid-cols-1{grid-template-columns:repeat(1,minmax(0,1fr));}.grid-cols-2{grid-template-columns:repeat(2,minmax(0,1fr));}.grid-cols-3{grid-template-columns:repeat(3,minmax(0,1fr));}.grid-cols-4{grid-template-columns:repeat(4,minmax(0,1fr));}
.items-center{align-items:center;}.items-start{align-items:flex-start;}.justify-between{justify-content:space-between;}.justify-center{justify-content:center;}
.gap-1{gap:.25rem;}.gap-1\\.5{gap:.375rem;}.gap-2{gap:.5rem;}.gap-3{gap:.75rem;}.gap-4{gap:1rem;}.gap-6{gap:1.5rem;}
.p-1{padding:.25rem;}.p-2{padding:.5rem;}.p-3{padding:.75rem;}.p-4{padding:1rem;}.p-5{padding:1.25rem;}.p-6{padding:1.5rem;}
.px-2{padding-left:.5rem;padding-right:.5rem;}.px-3{padding-left:.75rem;padding-right:.75rem;}.px-4{padding-left:1rem;padding-right:1rem;}
.py-1{padding-top:.25rem;padding-bottom:.25rem;}.py-1\\.5{padding-top:.375rem;padding-bottom:.375rem;}.py-2{padding-top:.5rem;padding-bottom:.5rem;}.py-3{padding-top:.75rem;padding-bottom:.75rem;}
.mt-1{margin-top:.25rem;}.mt-2{margin-top:.5rem;}.mt-3{margin-top:.75rem;}.mt-4{margin-top:1rem;}.mb-2{margin-bottom:.5rem;}.mb-3{margin-bottom:.75rem;}.mx-auto{margin-left:auto;margin-right:auto;}
.rounded{border-radius:.25rem;}.rounded-md{border-radius:.375rem;}.rounded-lg{border-radius:.5rem;}.rounded-xl{border-radius:.75rem;}.rounded-2xl{border-radius:1rem;}.rounded-full{border-radius:9999px;}
.border{border:1px solid var(--border);}.border-b{border-bottom:1px solid var(--border);}.border-t{border-top:1px solid var(--border);}
.bg-surface{background:var(--bg-surface);}.bg-canvas{background:var(--bg-canvas);}.bg-white\\/5{background:rgba(255,255,255,.05);}.bg-black\\/5{background:rgba(0,0,0,.05);}.bg-emerald-500\\/10{background:rgba(16,185,129,.1);}.bg-amber-500\\/10{background:rgba(245,158,11,.1);}.bg-red-500\\/10{background:rgba(239,68,68,.1);}.bg-blue-500\\/10{background:rgba(59,130,246,.1);}
.text-xs{font-size:.75rem;}.text-sm{font-size:.875rem;}.text-base{font-size:1rem;}.text-lg{font-size:1.125rem;}.text-xl{font-size:1.25rem;}.text-2xl{font-size:1.5rem;}
.font-normal{font-weight:400;}.font-medium{font-weight:500;}.font-semibold{font-weight:600;}.font-bold{font-weight:700;}.font-mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;}
.text-muted{color:var(--fg-muted);}.text-accent{color:var(--accent);}.text-emerald-400{color:#34d399;}.text-amber-400{color:#fbbf24;}.text-red-400{color:#f87171;}.text-blue-400{color:#60a5fa;}
.shadow-sm{box-shadow:0 1px 2px rgba(0,0,0,.18);}.shadow-md{box-shadow:0 4px 12px rgba(0,0,0,.22);}
.w-full{width:100%;}.h-full{height:100%;}.min-w-0{min-width:0;}.overflow-auto{overflow:auto;}.overflow-x-auto{overflow-x:auto;}.truncate{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.space-y-2>*+*{margin-top:.5rem;}.space-y-3>*+*{margin-top:.75rem;}.space-y-4>*+*{margin-top:1rem;}
table{width:100%;border-collapse:collapse;font-size:.8125rem;}th,td{padding:.5rem .625rem;border-bottom:1px solid var(--border);text-align:left;}th{color:var(--fg-muted);font-weight:600;}
button{cursor:pointer;font:inherit;color:var(--fg-primary);background:var(--bg-surface);border:1px solid var(--border);border-radius:.375rem;padding:.375rem .75rem;}
button:hover{border-color:var(--accent);}
svg{max-width:100%;height:auto;}
</style>`;

export function buildSandboxedReactDoc(rawCode: string, isDark: boolean): string {
  const encodedSource = JSON.stringify(rawCode);
  const vendorOrigin = resolveVendorOrigin();
  const reactUrl = `${vendorOrigin}/stage-vendor/react-runtime.mjs`;
  const reactDomUrl = `${vendorOrigin}/stage-vendor/react-runtime.mjs`;
  const jsxUrl = `${vendorOrigin}/stage-vendor/react-runtime.mjs`;
  const lucideUrl = `${vendorOrigin}/stage-vendor/lucide-fallback.mjs`;
  const localTsUrl = `${vendorOrigin}/stage-vendor/ts-compiler.mjs`;
  const cspMeta = buildSandboxCspMeta(vendorOrigin);
  const importMap = {
    imports: {
      react: reactUrl,
      'react-dom/client': reactDomUrl,
      'react/jsx-runtime': jsxUrl,
      'lucide-react': lucideUrl,
    },
  };
  return `<!doctype html>
<html class="${isDark ? 'dark' : 'light'}"><head><meta charset="utf-8"/>
${cspMeta}
${OFFLINE_UTILITY_STYLE}
<script type="importmap">
${JSON.stringify(importMap)}
</script>
${buildThemeStyle(isDark)}
${ERROR_BRIDGE_SCRIPT}
</head><body><div id="root"><div style="color:var(--fg-muted);font-size:12px;">Compiling React artifact…</div></div>
<script type="module">
import React from 'react';
import { createRoot } from 'react-dom/client';
const src = ${encodedSource};
const localTsUrl = ${JSON.stringify(localTsUrl)};
async function loadCompiler() {
  return await import(localTsUrl);
}
(async () => {
  try {
    const compiler = await loadCompiler();
    const hasDefaultExport = /export\\s+default\\b/.test(src);
    const wrapped = hasDefaultExport ? src : src + '\\nexport default (typeof App !== "undefined" ? App : () => null);';
    const { code } = compiler.transform(wrapped, { transforms: ['typescript', 'jsx'], jsxRuntime: 'automatic', production: true });
    const blobUrl = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    const mod = await import(blobUrl);
    URL.revokeObjectURL(blobUrl);
    const Comp = mod.default || mod.App || Object.values(mod).find((v) => typeof v === 'function');
    if (!Comp) throw new Error('No React component exported (export default function App() { ... })');
    createRoot(document.getElementById('root')).render(React.createElement(Comp));
  } catch (err) {
    document.getElementById('root').innerHTML = '';
    parent.postMessage({ type: 'custos-artifact-error', message: String(err?.message || err) }, '*');
  }
})();
</script></body></html>`;
}

export function buildSandboxedSvgDoc(rawSvg: string, isDark: boolean, zoomPercent: number): string {
  const stripped = rawSvg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(['"])[\s\S]*?\1/gi, '')
    .replace(/javascript:/gi, '');
  const bg = isDark ? '#111214' : '#f8f9fb';
  const dot = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)';
  const scale = Math.max(0.25, Math.min(4, zoomPercent / 100));
  const cspMeta = buildSandboxCspMeta('');
  return `<!doctype html><html><head><meta charset="utf-8"/>${cspMeta}<style>
html,body{margin:0;height:100%;display:flex;align-items:center;justify-content:center;background:radial-gradient(circle at 1px 1px,${dot} 1px,transparent 0) 0 0/16px 16px ${bg};overflow:auto;}
.stage{display:flex;align-items:center;justify-content:center;padding:24px;transform:scale(${scale});transform-origin:center center;transition:transform 120ms ease;}
svg{max-width:92vw;max-height:88vh;height:auto;}
</style></head><body><div class="stage">${stripped}</div></body></html>`;
}

export function buildSandboxedMermaidDoc(rawMermaid: string, isDark: boolean, zoomPercent: number): string {
  const cleaned = rawMermaid.replace(/^```mermaid\s*/i, '').replace(/```\s*$/, '').trim();
  const encoded = JSON.stringify(cleaned);
  const bg = isDark ? '#111214' : '#f8f9fb';
  const dot = isDark ? 'rgba(255,255,255,0.07)' : 'rgba(15,23,42,0.07)';
  const scale = Math.max(0.25, Math.min(4, zoomPercent / 100));
  const vendorOrigin = resolveVendorOrigin();
  const cspMeta = buildSandboxCspMeta(vendorOrigin);
  return `<!doctype html><html><head><meta charset="utf-8"/>
${cspMeta}
${ERROR_BRIDGE_SCRIPT}
<style>
html,body{margin:0;height:100%;display:flex;align-items:center;justify-content:center;background:radial-gradient(circle at 1px 1px,${dot} 1px,transparent 0) 0 0/16px 16px ${bg};color:${isDark ? '#e6e8ec' : '#141619'};font-family:-apple-system,BlinkMacSystemFont,'Inter',sans-serif;overflow:auto;}
#diagram{padding:24px;transform:scale(${scale});transform-origin:center center;transition:transform 120ms ease;}
svg{max-width:94vw;height:auto;}
</style></head><body>
<div id="diagram"><span style="font-size:12px;opacity:0.65;">Rendering diagram…</span></div>
<script type="module">
const definition = ${encoded};
const localMermaidUrl = ${JSON.stringify(vendorOrigin ? `${vendorOrigin}/stage-vendor/mermaid.mjs` : '/stage-vendor/mermaid.mjs')};
(async () => {
  try {
    const mermaidMod = await import(localMermaidUrl);
    const mermaid = mermaidMod.default || mermaidMod;
    mermaid.initialize({ startOnLoad: false, theme: ${isDark ? "'dark'" : "'default'"}, securityLevel: 'strict' });
    const { svg } = await mermaid.render('custos_mmd_' + Date.now(), definition);
    document.getElementById('diagram').innerHTML = svg;
  } catch (err) {
    try {
      window.parent?.postMessage({ type: 'custos-artifact-error', error: String(err && err.message ? err.message : err) }, '*');
    } catch {}
    const pre = document.createElement('pre');
    pre.style.cssText = 'max-width:90vw;overflow:auto;padding:12px;border-radius:8px;border:1px solid rgba(128,128,128,0.25);font-size:12px;';
    pre.textContent = definition;
    const el = document.getElementById('diagram');
    el.innerHTML = '';
    el.appendChild(pre);
  }
})();
</script></body></html>`;
}
