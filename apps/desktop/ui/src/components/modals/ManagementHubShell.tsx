import React from 'react';
import { Search, X } from 'lucide-react';
import { useAppContext } from '@/context/AppContext';

export interface HubNavItem {
  id: string;
  label: string;
  icon: React.ElementType;
}

export interface HubNavGroup {
  label?: string;
  items: HubNavItem[];
}

export interface ManagementHubShellProps {
  activeHub?: 'settings' | 'setup' | 'account';
  title: string;
  badge?: React.ReactNode;
  embedded?: boolean;
  closeLabel: string;
  onClose: () => void;
  navAriaLabel: string;
  groups: HubNavGroup[];
  activeId: string;
  onSelect: (id: string) => void;
  search?: {
    value: string;
    onChange: (value: string) => void;
    placeholder?: string;
    ariaLabel?: string;
  };
  children: React.ReactNode;
}

/** Shared single-owner chrome for Setup, Settings, and Account hubs. */
export const ManagementHubShell: React.FC<ManagementHubShellProps> = ({
  activeHub,
  title,
  badge,
  embedded = false,
  closeLabel,
  onClose,
  navAriaLabel,
  groups,
  activeId,
  onSelect,
  search,
  children,
}) => {
  const { openSettings, openSetup, openAccount } = useAppContext();

  const handleSwitchHub = (key: 'settings' | 'setup' | 'account') => {
    if (key === 'settings') openSettings();
    else if (key === 'setup') openSetup();
    else openAccount();
  };

  return (
  <div
    role="dialog"
    aria-modal="true"
    aria-label={title}
    className={
      embedded
        ? 'flex h-full min-h-0 flex-col bg-canvas'
        : 'fixed inset-0 z-50 flex items-center justify-center bg-overlay-backdrop p-4 backdrop-blur-xs'
    }
  >
    <div
      className={
        embedded
          ? 'flex h-full min-h-0 w-full flex-col overflow-hidden bg-canvas'
          : 'flex h-[680px] max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-border-default bg-canvas shadow-2xl'
      }
    >
      <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border-muted bg-surface-1 px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <h1 className="truncate text-sm font-semibold text-fg-editor">{title}</h1>
          {badge}
          <nav aria-label="Management hubs" className="hidden sm:flex items-center gap-1 rounded-md border border-border-subtle bg-surface-0 p-0.5 text-[11px]">
            {[
              { key: 'settings' as const, label: 'Settings' },
              { key: 'setup' as const, label: 'Setup' },
              { key: 'account' as const, label: 'Account' },
            ].map((hub) => {
              const active = activeHub ? activeHub === hub.key : title.toLowerCase().includes(hub.key);
              return (
                <button
                  key={hub.key}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => { if (!active) handleSwitchHub(hub.key); }}
                  className={`rounded px-2 py-0.5 transition cursor-pointer ${
                    active ? 'bg-surface-2 font-medium text-fg-editor' : 'text-fg-muted hover:text-fg-editor'
                  }`}
                >
                  {hub.label}
                </button>
              );
            })}
          </nav>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={closeLabel}
          className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-fg-muted hover:bg-surface-2 hover:text-fg-editor transition cursor-pointer"
        >
          <X className="size-4" />
        </button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
        <nav
          aria-label={navAriaLabel}
          className="w-full sm:w-56 shrink-0 border-b sm:border-b-0 sm:border-r border-border-muted bg-surface-1 p-3 overflow-y-auto max-h-52 sm:max-h-none"
        >
          <div className="space-y-4">
            {search && (
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-fg-subtle" />
                <input
                  type="text"
                  value={search.value}
                  onChange={(e) => search.onChange(e.target.value)}
                  placeholder={search.placeholder || 'Search…'}
                  aria-label={search.ariaLabel || 'Search'}
                  className="w-full rounded-lg border border-border-muted bg-canvas pl-8 pr-7 py-1.5 text-xs text-fg-editor placeholder:text-fg-subtle focus-visible:outline-2 focus-visible:outline-focus-ring focus:border-[var(--color-border-focus)]"
                />
                {search.value && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => search.onChange('')}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex size-5 items-center justify-center rounded text-fg-muted hover:text-fg-editor hover:bg-surface-2 cursor-pointer"
                  >
                    <X className="size-3" />
                  </button>
                )}
              </div>
            )}

            {groups.map((group, idx) => (
              <div key={group.label || idx} className="space-y-0.5">
                {group.label && (
                  <div className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-fg-subtle font-mono">
                    {group.label}
                  </div>
                )}
                {group.items.map(({ id, label, icon: Icon }) => {
                  const active = activeId === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-current={active ? 'page' : undefined}
                      onClick={() => onSelect(id)}
                      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-xs transition cursor-pointer ${
                        active
                          ? 'bg-surface-2 text-fg-editor font-medium shadow-xs ring-1 ring-inset ring-border-subtle'
                          : 'text-fg-muted hover:bg-surface-2/60 hover:text-fg-editor'
                      }`}
                    >
                      <Icon className="size-3.5 shrink-0" />
                      <span className="truncate">{label}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </nav>

        <div className="min-w-0 flex-1 overflow-y-auto p-5 sm:p-6">
          <div className="mx-auto w-full max-w-3xl">{children}</div>
        </div>
      </div>
    </div>
  </div>
  );
};
