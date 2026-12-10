import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Columns2, ChevronDown, MoreHorizontal } from 'lucide-react';
import type { CockpitPresetDescriptor } from '@/architecture/workbenchRegistry';

export interface CockpitPresetMenuProps {
  presets: readonly CockpitPresetDescriptor[];
  onApplyPreset: (preset: CockpitPresetDescriptor) => void;
}

export const CockpitPresetMenu: React.FC<CockpitPresetMenuProps> = ({ presets, onApplyPreset }) => {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 44, left: 16 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const toggleMenu = () => {
    setOpen((prev) => {
      const next = !prev;
      if (next && triggerRef.current) {
        const rect = triggerRef.current.getBoundingClientRect();
        const menuW = 256;
        const estH = Math.min(280, 44 + presets.length * 50);
        const left = Math.max(12, Math.min(rect.right - menuW, window.innerWidth - menuW - 12));
        const top = rect.bottom + 6 + estH > window.innerHeight ? Math.max(12, rect.top - estH - 6) : rect.bottom + 6;
        setCoords({ top, left });
      }
      return next;
    });
  };

  useEffect(() => {
    if (!open) return;
    const onPointer = (ev: MouseEvent) => {
      const target = ev.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener('mousedown', onPointer);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (!presets || presets.length === 0) return null;

  return (
    <div className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        onClick={toggleMenu}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Open Cockpit Layout Presets"
        title="Cockpit Layout Presets"
        className="inline-flex h-6 items-center gap-1 rounded border border-border-subtle/80 bg-surface-2/60 px-2 text-[10.5px] font-medium text-fg-muted hover:text-fg-editor hover:bg-surface-2 transition cursor-pointer"
      >
        <Columns2 className="size-3 shrink-0 text-workbench-accent" />
        <span className="cockpit-preset-label">Cockpits</span>
        <ChevronDown className="size-3 shrink-0 opacity-70" />
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            style={{ top: coords.top, left: coords.left }}
            className="fixed z-[120] w-[min(16rem,calc(100vw-24px))] rounded-xl border border-border-default bg-surface-overlay p-1.5 shadow-2xl"
          >
            <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-fg-muted">
              60/40 Split Cockpits
            </p>
            {presets.map((preset) => (
              <button
                key={preset.id}
                type="button"
                role="menuitem"
                onClick={() => {
                  onApplyPreset(preset);
                  setOpen(false);
                }}
                className="w-full rounded-lg px-2.5 py-1.5 text-left hover:bg-surface-2 transition cursor-pointer"
              >
                <div className="text-[11px] font-medium text-fg-editor">{preset.label}</div>
                <div className="text-[10px] text-fg-muted line-clamp-1">{preset.description}</div>
              </button>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
};

export interface OrcaLayoutMenuProps {
  activeTabId: string;
  otherGroups: Array<{ id: string }>;
  isEngineeringMode: boolean;
  deskLabel: string;
  deskScopeReady: boolean;
  deskCapabilitiesReady: boolean;
  deskUnavailableReason?: string;
  onSplitDown: () => void;
  onMoveTab: (targetGroupId: string) => void;
  onMergeAll: () => void;
  onClosePane: () => void;
  onArrangeDesk: () => void;
}

export const OrcaLayoutMenu: React.FC<OrcaLayoutMenuProps> = ({
  activeTabId,
  otherGroups,
  isEngineeringMode,
  deskLabel,
  deskScopeReady,
  deskCapabilitiesReady,
  deskUnavailableReason,
  onSplitDown,
  onMoveTab,
  onMergeAll,
  onClosePane,
  onArrangeDesk,
}) => {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 44, left: 16 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const toggle = () => {
    setOpen((prev) => {
      const next = !prev;
      if (next && triggerRef.current) {
        const rect = triggerRef.current.getBoundingClientRect();
        const menuW = 224;
        const left = Math.max(12, Math.min(rect.right - menuW, window.innerWidth - menuW - 12));
        const top = rect.bottom + 6 + 210 > window.innerHeight ? Math.max(12, rect.top - 210) : rect.bottom + 6;
        setCoords({ top, left });
      }
      return next;
    });
  };

  useEffect(() => {
    if (!open) return;
    const onPointer = (ev: MouseEvent) => {
      const target = ev.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener('mousedown', onPointer);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onPointer);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="canvas-layout-menu">
      <button
        ref={triggerRef}
        type="button"
        className="canvas-icon"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="More layout actions"
        title="More layout actions"
        onClick={toggle}
      >
        <MoreHorizontal size={14} />
      </button>
      {open &&
        createPortal(
          <div ref={menuRef} role="menu" style={{ top: coords.top, left: coords.left }} className="canvas-layout-popover">
            <p className="text-[10px] uppercase tracking-wider text-fg-muted px-2 py-1">Layout</p>
            <button type="button" role="menuitem" onClick={() => { onSplitDown(); setOpen(false); }}>
              Split down
            </button>
            {otherGroups.length > 0 && (
              <>
                <div className="h-px bg-border-default my-1" />
                {activeTabId && otherGroups.map((item, idx, arr) => (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitem"
                    onClick={() => { onMoveTab(item.id); setOpen(false); }}
                  >
                    {arr.length > 1 ? `Move tab to pane ${idx + 1}` : 'Move tab to next pane'}
                  </button>
                ))}
                <button type="button" role="menuitem" onClick={() => { onMergeAll(); setOpen(false); }}>
                  Merge all into one pane
                </button>
                <button type="button" role="menuitem" className="text-task-failed hover:text-task-failed" onClick={() => { onClosePane(); setOpen(false); }}>
                  Close pane
                </button>
              </>
            )}
            {!isEngineeringMode && (
              <>
                <div className="h-px bg-border-default my-1" />
                <button
                  type="button"
                  role="menuitem"
                  disabled={!deskScopeReady || !deskCapabilitiesReady}
                  title={!deskScopeReady ? 'Select a conversation and workspace first' : !deskCapabilitiesReady ? deskUnavailableReason || 'Some desk resources are unavailable' : 'Arrange existing resources without starting execution'}
                  onClick={() => { onArrangeDesk(); setOpen(false); }}
                >
                  Arrange full {deskLabel} desk
                </button>
              </>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
};
