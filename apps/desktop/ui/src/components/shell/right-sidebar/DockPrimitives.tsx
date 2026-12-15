import React from 'react';
import { Columns2, RefreshCw } from 'lucide-react';

export const DockCard: React.FC<{ icon?: React.ElementType; children: React.ReactNode }> = ({
  icon: Icon,
  children,
}) => (
  <div className="flex flex-col items-center justify-center px-3 py-6 text-center text-[11px] text-fg-subtle">
    {Icon && <Icon className="mb-1.5 size-5 opacity-35" />}
    {children}
  </div>
);

/** Orca-style quiet utility bar: context on the left; idle Split/Refresh reveal on hover/focus, live spinner always shows. */
export function DockHeaderBar({
  title,
  subtitle,
  loading,
  onRefresh,
  splitAction,
}: {
  title: string;
  subtitle?: string;
  loading: boolean;
  onRefresh: () => void;
  splitAction?: { label: string; title: string; onClick: () => void };
}) {
  return (
    <div className="group/dock flex h-6 items-center justify-between gap-2 px-1 text-[10.5px] text-fg-subtle">
      <div className="min-w-0 truncate font-medium select-none" title={subtitle || title}>
        {title}
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        {splitAction && (
          <button
            type="button"
            onClick={splitAction.onClick}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-fg-muted opacity-0 group-hover/dock:opacity-100 focus-visible:opacity-100 hover:bg-surface-2 hover:text-fg-editor transition cursor-pointer"
            title={splitAction.title}
          >
            <Columns2 className="size-3" />
            <span>{splitAction.label}</span>
          </button>
        )}
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className={`rounded p-1 text-fg-muted hover:bg-surface-2 hover:text-fg-editor transition cursor-pointer ${
            loading ? 'opacity-100' : 'opacity-0 group-hover/dock:opacity-100 focus-visible:opacity-100'
          }`}
          title="Refresh"
          aria-label={`Refresh ${title} in Right Sidebar`}
        >
          <RefreshCw className={`size-3 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>
    </div>
  );
}

import { CollapsibleSection } from '@/components/common/CollapsibleSection';

/** Orca-style collapsible section (chevron left, quiet count, flush borderless rows below). */
export const DockSection: React.FC<{
  title: string;
  count?: number;
  accentClass?: string;
  defaultOpen?: boolean;
  storageKey?: string;
  children: React.ReactNode;
}> = ({ title, count, defaultOpen = true, storageKey, children }) => (
  <CollapsibleSection
    title={title}
    count={count}
    defaultOpen={defaultOpen}
    storageKey={storageKey}
    bodyClassName="flex flex-col gap-0.5 pl-1"
  >
    {children}
  </CollapsibleSection>
);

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
