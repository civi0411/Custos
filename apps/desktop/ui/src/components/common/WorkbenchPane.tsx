import type { ReactNode } from 'react';
import { AlertCircle, Loader2, PanelLeft, PanelLeftClose } from 'lucide-react';
import type { WorkbenchPaneProps } from '@/types/workbench';
import { PaneHeader, type PaneHeaderProps } from './PaneHeader';

export function WorkbenchPane({
  title,
  paneId: _paneId,
  toolbar,
  statusBar,
  isLoading = false,
  error = null,
  onRefresh,
  emptyState = null,
  children,
  className = '',
}: WorkbenchPaneProps) {
  return (
    <section className={`wb-pane ${className}`}>
      {toolbar && (
        <header className="wb-pane-toolbar">
          {title && <span className="wb-pane-title font-medium text-xs text-fg-muted">{title}</span>}
          {toolbar}
        </header>
      )}
      {error ? (
        <WorkbenchError message={error} onRetry={onRefresh} />
      ) : isLoading ? (
        <div className="wb-empty" role="status">
          <Loader2 size={18} className="animate-spin text-fg-muted" aria-hidden="true" />
          <span>Loading...</span>
        </div>
      ) : emptyState ? (
        emptyState
      ) : (
        children
      )}
      {statusBar && (
        <footer className="wb-pane-statusbar text-2xs text-fg-subtle border-t border-border-subtle px-3 py-1">
          {statusBar}
        </footer>
      )}
    </section>
  );
}

/** Archetype 1: Chromeless full-bleed viewport with optional hover-revealed floating overlay capsule. */
export function ImmersivePane({
  overlayHeader,
  error,
  onRetry,
  children,
  className = '',
}: {
  overlayHeader?: Omit<PaneHeaderProps, 'density'>;
  error?: string | null;
  onRetry?: () => void;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`wb-pane relative flex h-full min-h-0 flex-col bg-canvas ${className}`}>
      <WorkbenchError message={error ?? null} onRetry={onRetry} />
      {overlayHeader && <PaneHeader {...overlayHeader} density="overlay" />}
      {children}
    </section>
  );
}

/** Archetype 2: Single 36px slotted header + scrollable/editor document surface. */
export function DocumentPane({
  header,
  error,
  onRetry,
  isLoading = false,
  emptyState = null,
  statusBar,
  children,
  className = '',
}: {
  header?: Omit<PaneHeaderProps, 'density'>;
  error?: string | null;
  onRetry?: () => void;
  isLoading?: boolean;
  emptyState?: ReactNode;
  statusBar?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <section className={`wb-pane ${className}`}>
      {header && <PaneHeader {...header} density="bar" />}
      <WorkbenchError message={error ?? null} onRetry={onRetry} />
      {isLoading ? (
        <div className="wb-empty" role="status">
          <Loader2 size={18} className="animate-spin text-fg-muted" aria-hidden="true" />
          <span>Loading...</span>
        </div>
      ) : emptyState ? (
        emptyState
      ) : (
        children
      )}
      {statusBar && (
        <footer className="wb-pane-statusbar text-2xs text-fg-subtle border-t border-border-subtle px-3 py-1">
          {statusBar}
        </footer>
      )}
    </section>
  );
}

/** Archetype 3: Single 36px slotted header with built-in master-list toggle + responsive .wb-split. */
export function SplitListPane({
  header,
  showList = true,
  onToggleList,
  listLabel = 'list',
  error,
  onRetry,
  master,
  detail,
  masterClassName = '',
  className = '',
}: {
  header?: Omit<PaneHeaderProps, 'density'>;
  showList?: boolean;
  onToggleList?: () => void;
  listLabel?: string;
  error?: string | null;
  onRetry?: () => void;
  master: ReactNode;
  detail: ReactNode;
  masterClassName?: string;
  className?: string;
}) {
  const leading = (
    <>
      {onToggleList && (
        <button
          type="button"
          className="wb-icon-button"
          aria-label={showList ? `Hide ${listLabel}` : `Show ${listLabel}`}
          title={showList ? `Hide ${listLabel}` : `Show ${listLabel}`}
          onClick={onToggleList}
        >
          {showList ? <PanelLeftClose size={14} /> : <PanelLeft size={14} />}
        </button>
      )}
      {header?.leading}
    </>
  );

  return (
    <section className={`wb-pane ${className}`}>
      {(header || onToggleList) && <PaneHeader {...header} leading={leading} density="bar" />}
      <WorkbenchError message={error ?? null} onRetry={onRetry} />
      <div className="wb-split flex min-h-0 flex-1">
        {showList && (
          <aside className={`wb-master flex min-h-0 flex-col border-r border-border-subtle ${masterClassName}`}>
            {master}
          </aside>
        )}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">{detail}</div>
      </div>
    </section>
  );
}

/** Archetype 4: Single 36px slotted header + dense telemetry/table/DAG workspace. */
export const TelemetryPane = DocumentPane;

export function WorkbenchEmptyState({
  title,
  description,
  action,
  busy = false,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  busy?: boolean;
}) {
  return (
    <div className="wb-empty" role={busy ? 'status' : undefined}>
      {busy && <Loader2 size={18} className="animate-spin text-workbench-accent" aria-hidden="true" />}
      <h2 className="text-fg-editor font-semibold">{title}</h2>
      {description && <p className="text-fg-muted">{description}</p>}
      {action && <div className="wb-empty-actions">{action}</div>}
    </div>
  );
}

export function WorkbenchError({
  message,
  onRetry,
}: {
  message: string | null;
  onRetry?: () => void;
}) {
  if (!message) return null;
  return (
    <div className="wb-error" role="alert">
      <AlertCircle size={14} className="shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1">{message}</span>
      {onRetry && (
        <button type="button" className="canvas-open-button shrink-0" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}
