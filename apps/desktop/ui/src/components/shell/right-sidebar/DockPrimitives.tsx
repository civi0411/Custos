import React from 'react';
import { RefreshCw } from 'lucide-react';

export const DockCard: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="px-1 py-1.5 text-[11px] text-fg-muted">{children}</div>
);

export function DockHeaderBar({
  title,
  subtitle,
  loading,
  onRefresh,
}: {
  title: string;
  subtitle?: string;
  loading: boolean;
  onRefresh: () => void;
}) {
  return (
    <div className="mb-1.5 flex items-center justify-between gap-2 px-1">
      <div className="truncate text-[10px] font-semibold uppercase tracking-wider text-fg-muted" title={subtitle}>
        {title}
      </div>
      <button
        type="button"
        onClick={onRefresh}
        disabled={loading}
        className="rounded p-1 text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
        title="Refresh"
        aria-label={`Refresh ${title} in Right Sidebar`}
      >
        <RefreshCw className={`size-3 ${loading ? 'animate-spin' : ''}`} />
      </button>
    </div>
  );
}

export function openMenuFromKeyboard(event: React.KeyboardEvent<HTMLElement>) {
  if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
  event.preventDefault();
  const rect = event.currentTarget.getBoundingClientRect();
  event.currentTarget.dispatchEvent(new MouseEvent('contextmenu', {
    bubbles: true,
    clientX: rect.left,
    clientY: rect.bottom,
  }));
}

export const copyValue = (value: string) => async () => {
  if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
  await navigator.clipboard.writeText(value);
};
