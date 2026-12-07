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
  const bg = isDark ? '#111214' : '#f8f9fb';
  const surface = isDark ? '#181a1f' : '#ffffff';
  const fg = isDark ? '#e6e8ec' : '#141619';
  const muted = isDark ? '#8b929e' : '#5f6672';
  const border = isDark ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.12)';
  const accent = isDark ? '#f59e0b' : '#059669';
  return `<style>
:root{color-scheme:${isDark ? 'dark' : 'light'};--bg-canvas:${bg};--bg-surface:${surface};--fg-primary:${fg};--fg-muted:${muted};--border:${border};--accent:${accent};}
*{box-sizing:border-box;}
body{margin:0;padding:16px;font-family:-apple-system,BlinkMacSystemFont,'Inter',sans-serif;background:var(--bg-canvas);color:var(--fg-primary);line-height:1.55;}
</style>`;
}

const ERROR_BRIDGE_SCRIPT = `<script>
window.addEventListener('error',function(e){parent.postMessage({type:'custos-artifact-error',message:String(e.message||'Runtime error')},'*');});
window.addEventListener('unhandledrejection',function(e){parent.postMessage({type:'custos-artifact-error',message:String((e.reason&&e.reason.message)||e.reason||'Unhandled rejection')},'*');});
</script>`;

export function buildSandboxedHtmlDoc(rawHtml: string, isDark: boolean): string {
  const themeStyle = buildThemeStyle(isDark);
  if (/<html[\s>]/i.test(rawHtml) || /<!doctype/i.test(rawHtml)) {
    if (/<head[\s>]/i.test(rawHtml)) {
      return rawHtml.replace(/<head([^>]*)>/i, `<head$1>${themeStyle}${ERROR_BRIDGE_SCRIPT}`);
    }
    return `${themeStyle}${ERROR_BRIDGE_SCRIPT}${rawHtml}`;
  }
  return `<!doctype html><html class="${isDark ? 'dark' : 'light'}"><head><meta charset="utf-8"/>${themeStyle}${ERROR_BRIDGE_SCRIPT}</head><body>${rawHtml}</body></html>`;
}

export function buildSandboxedReactDoc(rawCode: string, isDark: boolean): string {
  const encodedSource = JSON.stringify(rawCode);
  return `<!doctype html>
<html class="${isDark ? 'dark' : 'light'}"><head><meta charset="utf-8"/>
<script src="https://cdn.tailwindcss.com"></script>
<script type="importmap">
{"imports":{"react":"https://esm.sh/react@19.1.0","react-dom/client":"https://esm.sh/react-dom@19.1.0/client","react/jsx-runtime":"https://esm.sh/react@19.1.0/jsx-runtime","lucide-react":"https://esm.sh/lucide-react@0.469.0?external=react"}}
</script>
${buildThemeStyle(isDark)}
${ERROR_BRIDGE_SCRIPT}
</head><body><div id="root"><div style="color:var(--fg-muted);font-size:12px;">Compiling React artifact…</div></div>
<script type="module">
import React from 'react';
import { createRoot } from 'react-dom/client';
const src = ${encodedSource};
(async () => {
  try {
    const { transform } = await import('https://esm.sh/sucrase@3.35.0');
    const hasDefaultExport = /export\\s+default\\b/.test(src);
    const wrapped = hasDefaultExport ? src : src + '\\nexport default (typeof App !== "undefined" ? App : () => null);';
    const { code } = transform(wrapped, { transforms: ['typescript', 'jsx'], jsxRuntime: 'automatic', production: true });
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
  return `<!doctype html><html><head><meta charset="utf-8"/><style>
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
  return `<!doctype html><html><head><meta charset="utf-8"/>
${ERROR_BRIDGE_SCRIPT}
<style>
html,body{margin:0;height:100%;display:flex;align-items:center;justify-content:center;background:radial-gradient(circle at 1px 1px,${dot} 1px,transparent 0) 0 0/16px 16px ${bg};color:${isDark ? '#e6e8ec' : '#141619'};font-family:-apple-system,BlinkMacSystemFont,'Inter',sans-serif;overflow:auto;}
#diagram{padding:24px;transform:scale(${scale});transform-origin:center center;transition:transform 120ms ease;}
svg{max-width:94vw;height:auto;}
</style></head><body>
<div id="diagram"><span style="font-size:12px;opacity:0.65;">Rendering diagram…</span></div>
<script type="module">
const definition = ${encoded};
(async () => {
  try {
    const mermaidMod = await import('https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs');
    const mermaid = mermaidMod.default || mermaidMod;
    mermaid.initialize({ startOnLoad: false, theme: ${isDark ? "'dark'" : "'default'"}, securityLevel: 'strict' });
    const { svg } = await mermaid.render('custos_mmd_' + Date.now(), definition);
    document.getElementById('diagram').innerHTML = svg;
  } catch (err) {
    document.getElementById('diagram').innerHTML = '';
    parent.postMessage({ type: 'custos-artifact-error', message: String(err?.message || err) }, '*');
  }
})();
</script></body></html>`;
}
