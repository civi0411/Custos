import React, { useState, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  Globe,
  Code,
  RotateCw,
  Monitor,
  Tablet,
  Smartphone,
  Copy,
  Check,
  ExternalLink,
} from 'lucide-react';

const PREVIEW_SANDBOX_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: https:; font-src data:;";

function wrapSandboxedPreviewHtml(rawHtml: string): string {
  const cspTag = `<meta http-equiv="Content-Security-Policy" content="${PREVIEW_SANDBOX_CSP}">`;
  if (/<head[\s>]/i.test(rawHtml)) {
    return rawHtml.replace(/<head([^>]*)>/i, (match) => `${match}${cspTag}`);
  }
  if (/<html[\s>]/i.test(rawHtml)) {
    return rawHtml.replace(/<html([^>]*)>/i, (match) => `${match}<head>${cspTag}</head>`);
  }
  return `<!doctype html><html><head><meta charset="utf-8">${cspTag}</head><body>${rawHtml}</body></html>`;
}

function isHttpUrl(value: string): boolean {
  return /^https?:\/\//i.test(value.trim());
}

interface WebPreviewViewerProps {
  content: string;
  path: string;
  isReadOnly?: boolean;
  onChangeText?: (text: string) => void;
  onOpenInBrowser?: (url: string) => void;
  className?: string;
  headerSlot?: HTMLElement | null;
}

export const WebPreviewViewer: React.FC<WebPreviewViewerProps> = ({
  content,
  path,
  isReadOnly = true,
  onChangeText,
  onOpenInBrowser,
  className = '',
  headerSlot,
}) => {
  const [viewMode, setViewMode] = useState<'preview' | 'code'>('preview');
  const [deviceWidth, setDeviceWidth] = useState<'100%' | '768px' | '375px'>('100%');
  const [iframeKey, setIframeKey] = useState<number>(0);
  const [copied, setCopied] = useState(false);

  const sandboxedSrcDoc = useMemo(() => wrapSandboxedPreviewHtml(content), [content]);
  const externalHttpUrl = isHttpUrl(path) ? path.trim() : null;

  const handleRefresh = () => {
    setIframeKey((k) => k + 1);
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleOpenInBrowserWorkbench = () => {
    if (externalHttpUrl && onOpenInBrowser) {
      onOpenInBrowser(externalHttpUrl);
    }
  };

  const handleOpenExternal = () => {
    if (externalHttpUrl) {
      window.open(externalHttpUrl, '_blank', 'noopener,noreferrer');
    }
  };

  const toolbarControls = (
    <div className="flex items-center gap-1.5 shrink-0">
      <div className="flex items-center gap-0.5 bg-[var(--color-surface-2)] p-0.5 rounded-md border border-[var(--color-border-subtle)]">
        <button type="button" onClick={() => setViewMode('preview')} className={`flex h-5 items-center gap-1 px-2 rounded text-[11px] font-medium transition cursor-pointer ${viewMode === 'preview' ? 'bg-[var(--color-surface-3)] text-[var(--color-editor-fg)] shadow-sm' : 'text-[var(--color-fg-muted)] hover:text-[var(--color-editor-fg)]'}`}>
          <Globe className="h-3 w-3" />
          <span>Preview</span>
        </button>
        <button type="button" onClick={() => setViewMode('code')} className={`flex h-5 items-center gap-1 px-2 rounded text-[11px] font-medium transition cursor-pointer ${viewMode === 'code' ? 'bg-[var(--color-surface-3)] text-[var(--color-editor-fg)] shadow-sm' : 'text-[var(--color-fg-muted)] hover:text-[var(--color-editor-fg)]'}`}>
          <Code className="h-3 w-3" />
          <span>HTML</span>
        </button>
      </div>
      {viewMode === 'preview' && (
        <div className="hidden xl:flex items-center gap-0.5 bg-[var(--color-surface-2)] p-0.5 rounded-md border border-[var(--color-border-subtle)]">
          <button type="button" onClick={() => setDeviceWidth('100%')} title="Full Responsive" className={`p-0.5 rounded transition cursor-pointer ${deviceWidth === '100%' ? 'bg-[var(--color-surface-3)] text-[var(--color-editor-fg)]' : 'text-[var(--color-fg-muted)] hover:text-[var(--color-editor-fg)]'}`}>
            <Monitor className="h-3 w-3" />
          </button>
          <button type="button" onClick={() => setDeviceWidth('768px')} title="Tablet (768px)" className={`p-0.5 rounded transition cursor-pointer ${deviceWidth === '768px' ? 'bg-[var(--color-surface-3)] text-[var(--color-editor-fg)]' : 'text-[var(--color-fg-muted)] hover:text-[var(--color-editor-fg)]'}`}>
            <Tablet className="h-3 w-3" />
          </button>
          <button type="button" onClick={() => setDeviceWidth('375px')} title="Mobile (375px)" className={`p-0.5 rounded transition cursor-pointer ${deviceWidth === '375px' ? 'bg-[var(--color-surface-3)] text-[var(--color-editor-fg)]' : 'text-[var(--color-fg-muted)] hover:text-[var(--color-editor-fg)]'}`}>
            <Smartphone className="h-3 w-3" />
          </button>
        </div>
      )}
      {viewMode === 'preview' && (
        <>
          {externalHttpUrl && onOpenInBrowser && (
            <button type="button" onClick={handleOpenInBrowserWorkbench} className="p-1 rounded text-task-done hover:bg-[var(--color-surface-2)] transition cursor-pointer" title="Open in Browser Workbench tab">
              <Globe className="h-3.5 w-3.5" />
            </button>
          )}
          {externalHttpUrl && (
            <button type="button" onClick={handleOpenExternal} className="p-1 rounded text-[var(--color-fg-muted)] hover:text-[var(--color-editor-fg)] hover:bg-[var(--color-surface-2)] transition cursor-pointer" title="Open in external browser window">
              <ExternalLink className="h-3.5 w-3.5" />
            </button>
          )}
          <button type="button" onClick={handleRefresh} className="p-1 rounded text-[var(--color-fg-muted)] hover:text-[var(--color-editor-fg)] hover:bg-[var(--color-surface-2)] transition cursor-pointer" title="Reload preview">
            <RotateCw className="h-3.5 w-3.5" />
          </button>
        </>
      )}
      <button type="button" onClick={handleCopy} className="p-1 rounded text-[var(--color-fg-muted)] hover:text-[var(--color-editor-fg)] hover:bg-[var(--color-surface-2)] transition cursor-pointer" title="Copy HTML">
        {copied ? <Check className="h-3.5 w-3.5 text-task-active" /> : <Copy className="h-3.5 w-3.5" />}
      </button>
    </div>
  );

  return (
    <div className={`flex flex-col h-full bg-[var(--color-canvas)] text-[var(--color-editor-fg)] ${className}`}>
      {headerSlot ? (
        createPortal(toolbarControls, headerSlot)
      ) : headerSlot === undefined ? (
        <div className="flex h-9 shrink-0 items-center justify-end px-3 border-b border-[var(--color-border-subtle)] bg-[var(--color-surface-1)] text-xs select-none">
          {toolbarControls}
        </div>
      ) : null}

      {/* Main Content Area */}
      <div className="flex-1 overflow-auto flex justify-center bg-canvas-inset">
        {viewMode === 'preview' ? (
          <div
            style={{ width: deviceWidth }}
            className="h-full bg-white transition-[width] duration-200 border-x border-[var(--color-border-subtle)] shadow-xl relative"
          >
            <iframe
              key={iframeKey}
              title={path}
              srcDoc={sandboxedSrcDoc}
              sandbox="allow-scripts"
              className="w-full h-full border-none"
            />
          </div>
        ) : (
          <textarea
            value={content}
            readOnly={isReadOnly}
            onChange={(e) => onChangeText?.(e.target.value)}
            spellCheck={false}
            className="w-full h-full resize-none bg-[var(--color-canvas)] p-5 font-mono text-xs leading-relaxed text-[var(--color-editor-fg)] focus:outline-none selection:bg-surface-2"
          />
        )}
      </div>
    </div>
  );
};
