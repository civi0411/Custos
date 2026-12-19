import React, { useState, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { ZoomIn, ZoomOut, RotateCcw, Maximize2, Image as ImageIcon, Code, Copy, Check } from 'lucide-react';

interface VisualMediaViewerProps {
  path: string;
  content: string; // Base64 string for binary images, or SVG XML string
  isBinary?: boolean;
  sizeBytes?: number;
  className?: string;
  isReadOnly?: boolean;
  onChangeText?: (text: string) => void;
  headerSlot?: HTMLElement | null;
}

export const VisualMediaViewer: React.FC<VisualMediaViewerProps> = ({
  path,
  content,
  className = '',
  isReadOnly = true,
  onChangeText,
  headerSlot,
}) => {
  const isSvg = path.toLowerCase().endsWith('.svg');
  const [viewMode, setViewMode] = useState<'preview' | 'code'>(isSvg ? 'preview' : 'preview');
  const [zoomLevel, setZoomLevel] = useState<number>(100);
  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number } | null>(null);
  const [copied, setCopied] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  // Compute image source
  const imageSrc = useMemo(() => {
    if (isSvg) {
      if (content.startsWith('data:')) return content;
      // If SVG XML text
      const cleanSvg = content.trim();
      return `data:image/svg+xml;utf8,${encodeURIComponent(cleanSvg)}`;
    }

    if (content.startsWith('data:')) {
      return content;
    }

    // Determine mime type from extension
    const ext = path.split('.').pop()?.toLowerCase();
    let mime = 'image/png';
    if (ext === 'jpg' || ext === 'jpeg') mime = 'image/jpeg';
    else if (ext === 'webp') mime = 'image/webp';
    else if (ext === 'gif') mime = 'image/gif';
    else if (ext === 'ico') mime = 'image/x-icon';
    else if (ext === 'bmp') mime = 'image/bmp';

    return `data:${mime};base64,${content}`;
  }, [path, content, isSvg]);

  const handleImageLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    setNaturalSize({ width: img.naturalWidth, height: img.naturalHeight });
  };

  const handleZoomIn = () => setZoomLevel((z) => Math.min(500, z + 25));
  const handleZoomOut = () => setZoomLevel((z) => Math.max(25, z - 25));
  const handleResetZoom = () => setZoomLevel(100);
  const handleFit = () => setZoomLevel(75);

  const handleCopyCode = () => {
    navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const toolbarControls = (
    <div className="flex items-center gap-1.5 shrink-0">
      {isSvg && (
        <div className="flex items-center gap-0.5 bg-[var(--color-surface-2)] p-0.5 rounded-md border border-[var(--color-border-subtle)]">
          <button type="button" onClick={() => setViewMode('preview')} className={`flex h-5 items-center gap-1 px-2 rounded text-[11px] font-medium transition cursor-pointer ${viewMode === 'preview' ? 'bg-[var(--color-surface-3)] text-[var(--color-editor-fg)] shadow-sm' : 'text-[var(--color-fg-muted)] hover:text-[var(--color-editor-fg)]'}`}>
            <ImageIcon className="h-3 w-3" />
            <span>SVG</span>
          </button>
          <button type="button" onClick={() => setViewMode('code')} className={`flex h-5 items-center gap-1 px-2 rounded text-[11px] font-medium transition cursor-pointer ${viewMode === 'code' ? 'bg-[var(--color-surface-3)] text-[var(--color-editor-fg)] shadow-sm' : 'text-[var(--color-fg-muted)] hover:text-[var(--color-editor-fg)]'}`}>
            <Code className="h-3 w-3" />
            <span>XML</span>
          </button>
        </div>
      )}
      {naturalSize && viewMode === 'preview' && (
        <span className="hidden xl:inline text-[10.5px] font-mono text-[var(--color-fg-subtle)]">
          {naturalSize.width}×{naturalSize.height}
        </span>
      )}
      {viewMode === 'preview' ? (
        <div className="flex items-center gap-0.5">
          <button type="button" onClick={handleZoomOut} className="p-1 rounded text-[var(--color-fg-muted)] hover:text-[var(--color-editor-fg)] hover:bg-[var(--color-surface-2)] transition cursor-pointer" title="Zoom out">
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="w-9 text-center font-mono text-[10.5px] text-[var(--color-fg-muted)]">{zoomLevel}%</span>
          <button type="button" onClick={handleZoomIn} className="p-1 rounded text-[var(--color-fg-muted)] hover:text-[var(--color-editor-fg)] hover:bg-[var(--color-surface-2)] transition cursor-pointer" title="Zoom in">
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={handleResetZoom} className="p-1 rounded text-[var(--color-fg-muted)] hover:text-[var(--color-editor-fg)] hover:bg-[var(--color-surface-2)] transition cursor-pointer" title="Reset 100%">
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={handleFit} className="p-1 rounded text-[var(--color-fg-muted)] hover:text-[var(--color-editor-fg)] hover:bg-[var(--color-surface-2)] transition cursor-pointer" title="Fit to view (75%)">
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : (
        <button type="button" onClick={handleCopyCode} className="flex h-6 items-center px-1.5 rounded text-[11px] text-[var(--color-fg-muted)] hover:text-[var(--color-editor-fg)] hover:bg-[var(--color-surface-2)] transition cursor-pointer" title="Copy XML">
          {copied ? <Check className="h-3.5 w-3.5 text-task-active" /> : <Copy className="h-3.5 w-3.5" />}
        </button>
      )}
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

      {/* Viewport Area */}
      <div className="flex-1 overflow-auto relative">
        {viewMode === 'preview' ? (
          <div
            className="min-h-full min-w-full flex items-center justify-center p-8 overflow-auto"
            style={{
              backgroundImage: `
                linear-gradient(45deg, var(--color-surface-2) 25%, transparent 25%),
                linear-gradient(-45deg, var(--color-surface-2) 25%, transparent 25%),
                linear-gradient(45deg, transparent 75%, var(--color-surface-2) 75%),
                linear-gradient(-45deg, transparent 75%, var(--color-surface-2) 75%)
              `,
              backgroundSize: '20px 20px',
              backgroundPosition: '0 0, 0 10px, 10px -10px, -10px 0px',
            }}
          >
            <img
              ref={imgRef}
              src={imageSrc}
              alt={path}
              onLoad={handleImageLoad}
              style={{
                width: `${zoomLevel}%`,
                maxWidth: 'none',
                transition: 'width 0.15s ease-out',
                imageRendering: zoomLevel > 150 ? 'pixelated' : 'auto',
              }}
              className="rounded shadow-2xl drop-shadow-md select-none border border-[var(--color-border-subtle)]/50"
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
