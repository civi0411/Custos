import React, { useEffect, useRef } from 'react';
import { Paperclip, Sparkles, Compass, Plug } from 'lucide-react';

export interface ComposerPlusMenuProps {
  isOpen: boolean;
  onClose: () => void;
  onAddFilesOrPhotos: () => void;
  onInsertSkill?: () => void;
  onInsertPlan?: () => void;
  onOpenSkillsSetup?: () => void;
  position?: 'top' | 'bottom';
}

export const ComposerPlusMenu: React.FC<ComposerPlusMenuProps> = ({
  isOpen,
  onClose,
  onAddFilesOrPhotos,
  onInsertSkill,
  onInsertPlan,
  onOpenSkillsSetup,
  position = 'top',
}) => {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      ref={menuRef}
      className={`absolute ${
        position === 'top' ? 'bottom-full mb-2.5' : 'top-full mt-2.5'
      } left-0 w-[min(16rem,calc(100cqw-24px))] rounded-2xl bg-surface-1 border border-border-subtle shadow-2xl p-1.5 text-xs text-fg-editor z-50 select-none duration-150 backdrop-blur-md`}
      role="menu"
      aria-label="Add options menu"
    >
      <button
        type="button"
        onClick={() => {
          onAddFilesOrPhotos();
          onClose();
        }}
        className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-surface-2 transition-colors text-left cursor-pointer group"
        role="menuitem"
      >
        <div className="flex items-center gap-2.5">
          <Paperclip className="size-4 text-fg-muted group-hover:text-fg-editor transition-colors" />
          <span className="text-[13px] font-medium text-fg-editor">
            Attach text or code file
          </span>
        </div>
      </button>

      {onInsertSkill && (
        <button
          type="button"
          onClick={() => {
            onInsertSkill();
            onClose();
          }}
          className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-surface-2 transition-colors text-left cursor-pointer group"
          role="menuitem"
        >
          <div className="flex items-center gap-2.5">
            <Sparkles className="size-4 text-fg-muted group-hover:text-fg-editor transition-colors" />
            <span className="text-[13px] font-medium text-fg-editor">
              Insert Skill
            </span>
          </div>
          <code className="font-mono text-[10px] text-fg-subtle">/</code>
        </button>
      )}

      {onInsertPlan && (
        <button
          type="button"
          onClick={() => {
            onInsertPlan();
            onClose();
          }}
          className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-surface-2 transition-colors text-left cursor-pointer group"
          role="menuitem"
        >
          <div className="flex items-center gap-2.5">
            <Compass className="size-4 text-fg-muted group-hover:text-fg-editor transition-colors" />
            <span className="text-[13px] font-medium text-fg-editor">
              Plan before running
            </span>
          </div>
          <code className="font-mono text-[10px] text-fg-subtle">/plan</code>
        </button>
      )}
      {onOpenSkillsSetup && (
        <>
          <div className="my-1 mx-1.5 h-px bg-surface-2" />
          <button
            type="button"
            onClick={() => {
              onOpenSkillsSetup();
              onClose();
            }}
            className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-surface-2 transition-colors text-left cursor-pointer group"
            role="menuitem"
          >
            <div className="flex items-center gap-2.5">
              <Plug className="size-4 text-fg-muted group-hover:text-fg-editor transition-colors" />
              <span className="text-[13px] font-medium text-fg-editor">
                Skills, Plugins &amp; MCP…
              </span>
            </div>
          </button>
        </>
      )}
    </div>
  );
};
