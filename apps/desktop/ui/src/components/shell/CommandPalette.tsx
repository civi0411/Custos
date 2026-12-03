import WorktreeIcon from '~icons/codicon/worktree';
import React, { useState, useEffect, useRef } from 'react';
import {
  Search,
  Terminal,
  FileDiff,
  FolderTree,
  Bot,
  ShieldCheck,
  BookOpen,
  FlaskConical,
  MessageSquare,
  Code2,
  Settings2,
  Plus,
  ArrowRight,
  GitBranch,
  TrendingUp,
} from 'lucide-react';
import type { ActiveWorkbench } from '@/types/workbench';
import type { OrcaTabId } from '@/components/workbenches/OrcaTabbedContainer';
import { getActiveContributions } from '@/components/workbenches/registry';
import { useNavigate } from 'react-router-dom';
import { formatKeyCombo } from '@/lib/utils';
import { useAppContext } from '@/context/AppContext';

export interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  onSwitchMode: (mode: ActiveWorkbench) => void;
  onOpenTab: (id: OrcaTabId, title: string, url: string) => void;
  onNewSession: () => void;
  onOpenSettings: () => void;
  onOpenWorktrees: () => void;
  currentMode: ActiveWorkbench;
}

interface PaletteItem {
  id: string;
  category: 'tabs' | 'worktrees' | 'modes' | 'actions';
  title: string;
  subtitle?: string;
  icon: React.ElementType;
  iconColor?: string;
  badge?: string;
  shortcut?: string;
  action: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  isOpen,
  onClose,
  onSwitchMode,
  onOpenTab,
  onNewSession,
  onOpenSettings,
  onOpenWorktrees,
  currentMode
}) => {
  const { workspaces, setActiveWorkspaceId, activeWorkspaceId, installedWorkbenches } = useAppContext();
  const activeIds = new Set(getActiveContributions(installedWorkbenches).map((c) => c.canonicalId));
  const hasCoding = activeIds.has('coding');
  const hasResearch = activeIds.has('research');
  const hasQuant = activeIds.has('quant');
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [isOpen]);

  // Global Cmd+K / Cmd+P listener
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'p')) {
        e.preventDefault();
        if (isOpen) {
          onClose();
        } else {
          // Open handled by parent or toggled
        }
      }
      if (isOpen && e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const allItems: PaletteItem[] = [
    // Lenses
    {
      id: 'mode-copilot',
      category: 'modes',
      title: 'Switch to Copilot Lens',
      subtitle: 'Conversational steering & architecture advisory',
      icon: MessageSquare,
      iconColor: 'text-copilot',
      badge: currentMode === 'copilot' ? 'Current' : undefined,
      shortcut: `${formatKeyCombo({ alt: true, key: '3' })}`,
      action: () => { onSwitchMode('copilot'); onClose(); }
    },
    ...(hasCoding ? [{
      id: 'mode-engineering',
      category: 'modes' as const,
      title: 'Switch to Coding Workbench (ADE)',
      subtitle: 'Worktrees, code editing, terminal & git diffs',
      icon: Code2,
      iconColor: 'text-task-done',
      badge: currentMode === 'engineering' ? 'Current' : undefined,
      shortcut: `${formatKeyCombo({ alt: true, key: '1' })}`,
      action: () => { onSwitchMode('engineering'); onClose(); }
    }] : []),
    ...(hasResearch ? [{
      id: 'mode-research',
      category: 'modes' as const,
      title: 'Switch to Research Lab',
      subtitle: 'Literature corpus, claims matrix & reproducible runs',
      icon: FlaskConical,
      iconColor: 'text-research',
      badge: currentMode === 'research' ? 'Current' : undefined,
      shortcut: `${formatKeyCombo({ alt: true, key: '2' })}`,
      action: () => { onSwitchMode('research'); onClose(); }
    }] : []),
    ...(hasQuant ? [{
      id: 'mode-quant',
      category: 'modes' as const,
      title: 'Switch to Quant Workbench',
      subtitle: 'Alpha studio, backtesting tearsheets & paper execution',
      icon: TrendingUp,
      iconColor: 'text-task-blocked',
      badge: currentMode === 'quant' ? 'Current' : undefined,
      shortcut: `${formatKeyCombo({ alt: true, key: '4' })}`,
      action: () => { onSwitchMode('quant'); onClose(); }
    }] : []),

    // Workbench Tabs
    ...(hasCoding ? [
      {
        id: 'tab-terminal',
        category: 'tabs' as const,
        title: 'Open Terminal',
        subtitle: 'Bounded sovereign sandbox PTY shell',
        icon: Terminal,
        iconColor: 'text-task-done',
        action: () => { onOpenTab('terminal', 'Terminal', 'custos://terminal'); onClose(); }
      },
      {
        id: 'tab-changes',
        category: 'tabs' as const,
        title: 'Open Git Changes & Diffs',
        subtitle: 'Review staged and unstaged worktree patches',
        icon: FileDiff,
        iconColor: 'text-task-active',
        action: () => { onOpenTab('changes', 'Changes', 'custos://changes'); onClose(); }
      },
      {
        id: 'tab-files',
        category: 'tabs' as const,
        title: 'Open Workspace Files',
        subtitle: 'Browse repository tree and source files',
        icon: FolderTree,
        iconColor: 'text-fg-muted',
        action: () => { onOpenTab('files', 'Files', 'custos://files'); onClose(); }
      },
    ] : []),
    ...(hasResearch ? [
      {
        id: 'tab-literature',
        category: 'tabs' as const,
        title: 'Open Literature Corpus',
        subtitle: 'Verified scientific papers, DOIs and passages',
        icon: BookOpen,
        iconColor: 'text-research',
        action: () => { onOpenTab('literature', 'Literature', 'custos://research/literature'); onClose(); }
      },
      {
        id: 'tab-claims',
        category: 'tabs' as const,
        title: 'Open Claims Matrix',
        subtitle: 'Grounding levels, contradiction detection & evidence',
        icon: ShieldCheck,
        iconColor: 'text-task-done',
        action: () => { onOpenTab('claims', 'Claims Matrix', 'custos://research/claims'); onClose(); }
      },
    ] : []),
    ...(hasQuant ? [
      {
        id: 'tab-alpha',
        category: 'tabs' as const,
        title: 'Open Alpha Studio',
        subtitle: 'Formula synthesis, point-in-time backtest & strategy verification',
        icon: TrendingUp,
        iconColor: 'text-task-blocked',
        action: () => { onOpenTab('alpha', 'Alpha Studio', 'custos://quant/alpha'); onClose(); }
      },
    ] : []),
    {
      id: 'tab-kanban',
      category: 'tabs',
      title: 'Open Supervision',
      subtitle: 'Inspect real runs, blocked work and results across workbenches',
      icon: Bot,
      iconColor: 'text-research',
      shortcut: `${formatKeyCombo({ ctrlOrCmd: true, alt: true, key: 'K' })}`,
      action: () => { navigate('/dashboard'); onClose(); }
    },

    // Worktrees
    ...(hasCoding ? [
      {
        id: 'worktree-manager',
        category: 'worktrees' as const,
        title: 'Manage Git Worktrees (Custos Lifecycle)',
        subtitle: 'Switch branches, inspect modified files, merge or ship',
        icon: WorktreeIcon,
        iconColor: 'text-task-done',
        action: () => { onOpenWorktrees(); onClose(); }
      },
      ...workspaces.map((ws) => ({
        id: `jump-wt-${ws.id}`,
        category: 'worktrees' as const,
        title: `Jump to Worktree: ${ws.name}`,
        subtitle: `${ws.path} (${ws.active_branch || ws.name || 'worktree'})`,
        icon: GitBranch,
        iconColor: ws.id === activeWorkspaceId ? 'text-workbench-accent' : 'text-task-done',
        badge: ws.id === activeWorkspaceId ? 'Active' : (ws.dirty_manifest?.is_dirty ? `${ws.dirty_manifest.modified_files?.length || 0}*` : undefined),
        action: () => {
          setActiveWorkspaceId(ws.id);
          onClose();
        },
      })),
    ] : []),

    // Quick Actions
    {
      id: 'action-new-task',
      category: 'actions',
      title: 'Create New Task / Session',
      subtitle: 'Start clean dialogue or bounded agent execution',
      icon: Plus,
        iconColor: 'text-task-active',
      shortcut: `${formatKeyCombo({ ctrlOrCmd: true, key: 'N' })}`,
      action: () => { onNewSession(); onClose(); }
    },
    {
      id: 'action-settings',
      category: 'actions',
      title: 'Open Settings',
      subtitle: 'Configure models, API keys, and sandbox permissions',
      icon: Settings2,
        iconColor: 'text-fg-muted',
      shortcut: `${formatKeyCombo({ ctrlOrCmd: true, key: ',' })}`,
      action: () => { onOpenSettings(); onClose(); }
    }
  ];

  const filteredItems = allItems.filter((item) => {
    if (!query.trim()) return true;
    const q = query.toLowerCase();
    return (
      item.title.toLowerCase().includes(q) ||
      (item.subtitle && item.subtitle.toLowerCase().includes(q)) ||
      item.category.toLowerCase().includes(q)
    );
  });

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev + 1) % Math.max(1, filteredItems.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev - 1 + filteredItems.length) % Math.max(1, filteredItems.length));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filteredItems[selectedIndex]) {
        filteredItems[selectedIndex].action();
      }
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-start justify-center pt-24 px-4 bg-overlay-backdrop backdrop-blur-sm animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-surface-1 border border-border-default rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[75vh] animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input Bar */}
        <div className="flex items-center gap-3 px-4 py-3 border-b border-border-muted bg-surface-1">
          <Search className="w-5 h-5 text-fg-muted shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Type a command, search tabs, worktrees, or switch lens..."
            className="flex-1 bg-transparent border-none outline-none text-fg-editor placeholder-fg-subtle text-sm"
          />
          <kbd className="hidden sm:inline-flex items-center gap-0.5 px-2 py-0.5 text-[11px] font-mono text-fg-muted bg-surface-2 border border-border-default rounded">
            ESC
          </kbd>
        </div>

        {/* Results List */}
        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {filteredItems.length === 0 ? (
            <div className="py-12 text-center text-sm text-fg-muted">
              No matching commands or worktrees found for "{query}"
            </div>
          ) : (
            filteredItems.map((item, index) => {
              const isSelected = index === selectedIndex;
              const Icon = item.icon;
              return (
                <div
                  key={item.id}
                  onClick={item.action}
                  onMouseEnter={() => setSelectedIndex(index)}
                  className={`flex items-center justify-between px-3 py-2.5 rounded-xl cursor-pointer transition ${
                    isSelected ? 'bg-surface-2 text-fg-editor font-medium' : 'text-fg-muted hover:text-fg-editor hover:bg-surface-2/60'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`p-1.5 rounded-lg bg-surface-2 border border-border-default ${item.iconColor || 'text-fg-muted'}`}>
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-fg-editor flex items-center gap-2">
                        <span className="truncate">{item.title}</span>
                        {item.badge && (
                          <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-surface-3 text-fg-muted border border-border-default">
                            {item.badge}
                          </span>
                        )}
                      </div>
                      {item.subtitle && (
                        <div className="text-[11px] text-fg-muted truncate">{item.subtitle}</div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 ml-3">
                    {item.shortcut && (
                      <kbd className="px-1.5 py-0.5 text-[10px] font-mono text-fg-muted bg-surface-2 border border-border-default rounded">
                        {item.shortcut}
                      </kbd>
                    )}
                    {isSelected && <ArrowRight className="w-3.5 h-3.5 text-workbench-accent" />}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-2 border-t border-border-muted bg-surface-1 flex items-center justify-between text-[11px] text-fg-muted">
          <div className="flex items-center gap-3">
            <span><kbd className="px-1 py-0.5 rounded bg-surface-2 border border-border-default">↑↓</kbd> to navigate</span>
            <span><kbd className="px-1 py-0.5 rounded bg-surface-2 border border-border-default">↵</kbd> to select</span>
          </div>
          <span className="font-mono text-[10px] text-fg-subtle">Custos Command Center</span>
        </div>
      </div>
    </div>
  );
};
