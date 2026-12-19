import WorktreeIcon from '~icons/codicon/worktree';
import React, { useState, useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { TRANSITION_DISMISS, TRANSITION_MENU } from '@/lib/motion';
import {
  Search,
  Terminal,
  FileDiff,
  FolderTree,
  Bot,
  ShieldCheck,
  BookOpen,
  FlaskConical,
  Code2,
  Settings2,
  Plus,
  ArrowRight,
  GitBranch,
  TrendingUp,
  Inbox,
  FileText,
  Send,
  Clock,
  Plug,
  Sparkles,
} from 'lucide-react';
import type { ActiveWorkbench } from '@/types/workbench';
import type { OrcaTabId } from '@/components/workbenches/OrcaTabbedContainer';
import { getActiveContributions } from '@/components/workbenches/registry';
import { useNavigate } from 'react-router-dom';
import { formatKeyCombo } from '@/lib/utils';
import { buildBossRoomRoute } from '@/architecture/bossNavigation';
import { useAppContext } from '@/context/AppContext';
import { useGovernance } from '@/context/GovernanceContext';
import { useOptionalStage } from '@/components/stage/StageContext';

import { emitAppEvent } from '@/lib/appEvents';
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
  const { workspaces, setActiveWorkspaceId, activeWorkspaceId, installedWorkbenches, workbenchStates, setIsInspectorOpen, setIsOpenProjectOpen, openSetup, openAccount } = useAppContext();
  const { personas } = useGovernance();
  const stage = useOptionalStage();
  const activeIds = new Set(getActiveContributions(installedWorkbenches).map((c) => c.canonicalId));
  const hasCoding = activeIds.has('coding');
  const hasResearch = activeIds.has('research');
  const hasQuant = activeIds.has('quant');
  const openLibraryItem = (canonical: 'coding' | 'research' | 'quant', modeId: ActiveWorkbench, label: string, subtitle: string, icon: React.ElementType, iconColor: string, shortcutKey: string): PaletteItem => {
    const state = workbenchStates?.[canonical] ?? 'not_installed';
    const isDisabled = state === 'disabled';
    const isBundled = state === 'bundled_ready';
    return {
      id: `install-${canonical}`,
      category: 'modes',
      title: `Switch to ${label} Workbench`,
      subtitle: `${subtitle} · ${isDisabled ? 'Turned off — click to enable' : isBundled ? 'Bundled — click to enable' : 'Download on demand'}`,
      icon,
      iconColor,
      badge: isDisabled ? 'Turned Off' : isBundled ? 'Ready' : 'Not Installed',
      shortcut: `${formatKeyCombo({ alt: true, key: shortcutKey })}`,
      action: () => { onSwitchMode(modeId); onClose(); },
    };
  };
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

  // Escape dismissal when open (Cmd+K / Cmd+P toggle is handled centrally in GlobalShellShortcuts)
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const allItems: PaletteItem[] = [
    // Lenses (shortcuts match BUILTIN_CONTRIBUTIONS: Alt+1 Copilot, Alt+2 Coding, Alt+3 Research, Alt+4 Quant)
    {
      id: 'mode-copilot',
      category: 'modes',
      title: 'Switch to Copilot Workbench',
      subtitle: 'Tasks, drafts, notes, outbox & automations',
      icon: Sparkles,
      iconColor: 'text-copilot',
      badge: currentMode === 'copilot' ? 'Current' : undefined,
      shortcut: `${formatKeyCombo({ alt: true, key: '1' })}`,
      action: () => { onSwitchMode('copilot'); onClose(); }
    },
    ...(hasCoding ? [{
      id: 'mode-engineering',
      category: 'modes' as const,
      title: 'Switch to Coding Workbench',
      subtitle: 'Worktrees, code editor, terminal & coding agents',
      icon: Code2,
      iconColor: 'text-task-done',
      badge: currentMode === 'engineering' ? 'Current' : undefined,
      shortcut: `${formatKeyCombo({ alt: true, key: '2' })}`,
      action: () => { onSwitchMode('engineering'); onClose(); }
    }] : [openLibraryItem('coding', 'engineering', 'Coding', 'Worktrees, code editor, terminal & coding agents', Code2, 'text-task-done', '2')]),
    ...(hasResearch ? [{
      id: 'mode-research',
      category: 'modes' as const,
      title: 'Switch to Research Workbench',
      subtitle: 'Notebook, sources, findings & reproducible runs',
      icon: FlaskConical,
      iconColor: 'text-research',
      badge: currentMode === 'research' ? 'Current' : undefined,
      shortcut: `${formatKeyCombo({ alt: true, key: '3' })}`,
      action: () => { onSwitchMode('research'); onClose(); }
    }] : [openLibraryItem('research', 'research', 'Research', 'Notebook, sources, findings & reproducible runs', FlaskConical, 'text-research', '3')]),
    ...(hasQuant ? [{
      id: 'mode-quant',
      category: 'modes' as const,
      title: 'Switch to Quant Workbench',
      subtitle: 'Alpha studio, tearsheet, risk audit & execution',
      icon: TrendingUp,
      iconColor: 'text-task-blocked',
      badge: currentMode === 'quant' ? 'Current' : undefined,
      shortcut: `${formatKeyCombo({ alt: true, key: '4' })}`,
      action: () => { onSwitchMode('quant'); onClose(); }
    }] : [openLibraryItem('quant', 'quant', 'Quant', 'Alpha studio, tearsheet, risk audit & execution', TrendingUp, 'text-task-blocked', '4')]),

    // Copilot & Project Surfaces
    ...(currentMode === 'engineering' ? [{
      id: 'open-project-folder',
      category: 'actions' as const,
      title: 'Open or Switch Project Folder…',
      subtitle: 'Open local Git repository, folder, or clone from GitHub',
      icon: FolderTree,
      iconColor: 'text-workbench-accent',
      shortcut: `${formatKeyCombo({ ctrlOrCmd: true, key: 'O' })}`,
      action: () => { setIsOpenProjectOpen(true); onClose(); }
    }] : []),
    {
      id: 'copilot-inbox',
      category: 'actions',
      title: 'Toggle Right Inspector',
      subtitle: 'Inspect context, changes, study, or live risk for this workbench',
      icon: Inbox,
      iconColor: 'text-task-blocked',
      shortcut: `${formatKeyCombo({ alt: true, key: 'I' })}`,
      action: () => { setIsInspectorOpen((prev) => !prev); onClose(); }
    },
    ...(stage ? [{
      id: 'open-sovereign-stage',
      category: 'actions' as const,
      title: 'Open Sovereign Stage',
      subtitle: 'Inspect generated artifacts, previews, diffs, and deliverable shelf',
      icon: Sparkles,
      iconColor: 'text-workbench-accent',
      shortcut: `${formatKeyCombo({ ctrlOrCmd: true, shift: true, key: 'M' })}`,
      action: () => { stage.openStageShelf(); onClose(); }
    }] : []),
    {
      id: 'ask-boss',
      category: 'actions',
      title: 'Ask Boss (Chief of Staff)',
      subtitle: `Open Team (${formatKeyCombo({ ctrl: true, key: '2' })}) · delegate across workbenches`,
      icon: Sparkles,
      iconColor: 'text-state-success',
      action: () => { navigate(buildBossRoomRoute({ personaId: 'boss' })); onClose(); }
    },
    ...(currentMode === 'engineering' && activeWorkspaceId ? [{
      id: 'hand-workspace-boss',
      category: 'actions' as const,
      title: 'Hand Active Workspace to Boss…',
      subtitle: 'Start a new Boss topic thread with active workspace context',
      icon: Sparkles,
      iconColor: 'text-workbench-accent',
      action: () => {
        const wsLabel = workspaces.find((w) => w.id === activeWorkspaceId)?.name || 'current workspace';
        navigate(buildBossRoomRoute({ personaId: 'boss', threadId: 'new', prompt: `Review ${wsLabel} and coordinate next steps.` }));
        onClose();
      }
    }] : []),
    ...personas
      .filter((p) => p.id !== 'boss' && p.role_tier !== 'boss')
      .map((p) => ({
        id: `bot-${p.id}`,
        category: 'tabs' as const,
        title: `Bot: ${p.name}`,
        subtitle: `@${p.id}${p.role ? ` · ${p.role}` : ''}`,
        icon: Bot,
        iconColor: 'text-fg-muted',
        action: () => {
          navigate(buildBossRoomRoute({ personaId: p.id }));
          onClose();
        },
      })),
    ...(currentMode === 'copilot' ? [
      {
        id: 'tab-notes',
        category: 'tabs' as const,
        title: 'Open Personal Notes',
        subtitle: 'Markdown scratchpad and versioned notes',
        icon: FileText,
        iconColor: 'text-workbench-accent',
        action: () => { onOpenTab('notes', 'Notes', 'custos://resource/notes'); onClose(); }
      },
      {
        id: 'tab-drafts',
        category: 'tabs' as const,
        title: 'Open Drafts',
        subtitle: 'Draft and lock outbound messages before queuing to Outbox',
        icon: Send,
        iconColor: 'text-workbench-accent',
        action: () => { onOpenTab('drafts', 'Drafts', 'custos://resource/drafts'); onClose(); }
      },
      {
        id: 'tab-outbox',
        category: 'tabs' as const,
        title: 'Open Outbox Approvals',
        subtitle: 'Review and send pending actions',
        icon: ShieldCheck,
        iconColor: 'text-task-blocked',
        action: () => { onOpenTab('outbox', 'Outbox', 'custos://resource/outbox'); onClose(); }
      },
      {
        id: 'tab-automations',
        category: 'tabs' as const,
        title: 'Open Automations',
        subtitle: 'Scheduled tasks and triggers',
        icon: Clock,
        iconColor: 'text-fg-muted',
        action: () => { onOpenTab('automations', 'Automations', 'custos://resource/automations'); onClose(); }
      },
    ] : []),
    {
      id: 'tab-connections',
      category: 'actions',
      title: 'Open MCP Tools & Skills',
      subtitle: 'Configure MCP servers, prompt skills (SKILL.md), and capabilities',
      icon: Plug,
      iconColor: 'text-fg-muted',
      action: () => { openSetup('extensions'); onClose(); }
    },
    {
      id: 'continuity-handoff', category: 'actions', title: 'Hand Off / Export Capsule…',
      subtitle: 'Seal encrypted .cstb bundle (Airgap, My Devices, or Teammate)',
      icon: ShieldCheck, iconColor: 'text-workbench-accent',
      action: () => { emitAppEvent('custos:open-continuity-handoff'); onClose(); }
    },
    {
      id: 'continuity-resume', category: 'actions', title: 'Resume .cstb Capsule…',
      subtitle: 'Inspect & hydrate an encrypted bundle into an isolated worktree',
      icon: GitBranch, iconColor: 'text-task-active',
      action: () => { emitAppEvent('custos:open-continuity-resume'); onClose(); }
    },

    // Workbench Tabs (strictly scoped to currentMode)
    ...(hasCoding && currentMode === 'engineering' ? [
      {
        id: 'tab-terminal',
        category: 'tabs' as const,
        title: 'Open Terminal',
        subtitle: 'Interactive command-line shell in the active worktree',
        icon: Terminal,
        iconColor: 'text-task-done',
        action: () => { onOpenTab('terminal', 'Terminal', 'custos://resource/terminal'); onClose(); }
      },
      {
        id: 'tab-changes',
        category: 'tabs' as const,
        title: 'Open Code Editor & Git Diffs',
        subtitle: 'Browse repository files and review staged/unstaged patches',
        icon: FileDiff,
        iconColor: 'text-task-active',
        action: () => { onOpenTab('files', 'Code Editor', 'custos://resource/files'); onClose(); }
      },
    ] : []),
    ...(hasResearch && currentMode === 'research' ? [
      {
        id: 'tab-lab',
        category: 'tabs' as const,
        title: 'Open Lab & Notebook',
        subtitle: 'Interactive Python notebook, experiment runs, training & methods',
        icon: FlaskConical,
        iconColor: 'text-research',
        action: () => { onOpenTab('lab', 'Lab & Notebook', 'custos://resource/lab'); onClose(); }
      },
      {
        id: 'tab-literature',
        category: 'tabs' as const,
        title: 'Open Sources (Literature)',
        subtitle: 'Verified scientific papers, DOIs and passages',
        icon: BookOpen,
        iconColor: 'text-research',
        action: () => { onOpenTab('literature', 'Sources', 'custos://resource/literature'); onClose(); }
      },
      {
        id: 'tab-claims',
        category: 'tabs' as const,
        title: 'Open Findings (Claims Matrix)',
        subtitle: 'Grounding levels, contradiction detection & evidence',
        icon: ShieldCheck,
        iconColor: 'text-task-done',
        action: () => { onOpenTab('findings', 'Findings', 'custos://resource/findings'); onClose(); }
      },
    ] : []),
    ...(hasQuant && currentMode === 'quant' ? [
      {
        id: 'tab-alpha',
        category: 'tabs' as const,
        title: 'Open Alpha Studio',
        subtitle: 'Formula synthesis, point-in-time backtest & strategy discovery',
        icon: TrendingUp,
        iconColor: 'text-task-blocked',
        action: () => { onOpenTab('alpha', 'Alpha Studio', 'custos://resource/alpha'); onClose(); }
      },
      {
        id: 'tab-tearsheet',
        category: 'tabs' as const,
        title: 'Open Tearsheet',
        subtitle: 'Vectorized backtest equity curve & performance analytics',
        icon: TrendingUp,
        iconColor: 'text-task-active',
        action: () => { onOpenTab('tearsheet', 'Tearsheet', 'custos://resource/tearsheet'); onClose(); }
      },
      {
        id: 'tab-risk-audit',
        category: 'tabs' as const,
        title: 'Open Risk Audit',
        subtitle: 'Deflated Sharpe ratio, PBO & lookahead bias audit',
        icon: ShieldCheck,
        iconColor: 'text-task-blocked',
        action: () => { onOpenTab('risk_audit', 'Risk Audit', 'custos://resource/risk_audit'); onClose(); }
      },
      {
        id: 'tab-execution',
        category: 'tabs' as const,
        title: 'Open Execution Desk',
        subtitle: 'Paper execution, order tickets & risk circuit breakers',
        icon: Terminal,
        iconColor: 'text-task-done',
        action: () => { onOpenTab('execution', 'Execution', 'custos://resource/execution'); onClose(); }
      },
    ] : []),
    {
      id: 'tab-kanban',
      category: 'tabs',
      title: 'Open Activity',
      subtitle: 'Inspect live runs, tasks, and step-by-step timelines',
      icon: Bot,
      iconColor: 'text-research',
      action: () => { navigate('/dashboard'); onClose(); }
    },

    // Worktrees
    ...(hasCoding && currentMode === 'engineering' ? [
      {
        id: 'worktree-manager',
        category: 'worktrees' as const,
        title: 'Manage Worktrees',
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
      subtitle: 'Start a new chat or task',
      icon: Plus,
      iconColor: 'text-task-active',
      shortcut: `${formatKeyCombo({ ctrlOrCmd: true, key: 'N' })}`,
      action: () => { onNewSession(); onClose(); }
    },
    {
      id: 'action-setup',
      category: 'actions',
      title: 'Open Setup & Environment',
      subtitle: 'Configure AI accounts, local runtimes, MCP tools, and gateway/mobile',
      icon: Settings2,
      iconColor: 'text-workbench-accent',
      shortcut: `${formatKeyCombo({ ctrlOrCmd: true, shift: true, key: ',' })}`,
      action: () => { openSetup('extensions'); onClose(); }
    },
    {
      id: 'action-account-profile',
      category: 'actions',
      title: 'Open Account & Profile',
      subtitle: 'GitHub identity, repository bindings, usage quotas, and access keys',
      icon: GitBranch,
      iconColor: 'text-task-active',
      action: () => { openAccount('profile'); onClose(); }
    },
    {
      id: 'action-account-quotas',
      category: 'actions',
      title: 'Open Usage & Quotas',
      subtitle: 'Inspect token usage and provider rate limits',
      icon: GitBranch,
      iconColor: 'text-fg-muted',
      action: () => { openAccount('quotas'); onClose(); }
    },
    {
      id: 'action-settings',
      category: 'actions',
      title: 'Open Settings',
      subtitle: 'Appearance, startup preferences, shortcuts, storage, and approvals',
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

  const listRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const selectedEl = listRef.current?.querySelector<HTMLElement>('[data-selected="true"]');
    selectedEl?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex, isOpen]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (filteredItems.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev + 1) % filteredItems.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev - 1 + filteredItems.length) % filteredItems.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filteredItems[selectedIndex]) {
        filteredItems[selectedIndex].action();
      }
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="Command palette"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: TRANSITION_DISMISS }}
          transition={TRANSITION_MENU}
          className="fixed inset-0 z-[100] flex items-start justify-center pt-24 px-4 bg-overlay-backdrop backdrop-blur-sm"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: -4, transition: TRANSITION_DISMISS }}
            transition={TRANSITION_MENU}
            className="w-full max-w-2xl bg-surface-1 border border-border-default rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[75vh]"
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
            className="flex-1 bg-transparent border-none outline-none focus-visible:ring-1 focus-visible:ring-focus-ring rounded px-1 text-fg-editor placeholder-fg-subtle text-sm"
          />
          <kbd className="hidden sm:inline-flex items-center gap-0.5 px-2 py-0.5 text-[11px] font-mono text-fg-muted bg-surface-2 border border-border-default rounded">
            ESC
          </kbd>
        </div>

        {/* Results List */}
        <div ref={listRef} role="listbox" aria-label="Command palette results" className="flex-1 overflow-y-auto p-2 space-y-1">
          {filteredItems.length === 0 ? (
            <div className="py-12 text-center text-sm text-fg-muted">
              No matching commands or worktrees found for "{query}"
            </div>
          ) : (
            filteredItems.map((item, index) => {
              const isSelected = index === selectedIndex;
              const Icon = item.icon;
              const prevCategory = index > 0 ? filteredItems[index - 1]?.category : null;
              const showSection = item.category !== prevCategory;
              return (
                <React.Fragment key={item.id}>
                  {showSection && <div className="px-3 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">{item.category}</div>}
                  <div
                    role="option" aria-selected={isSelected} data-selected={isSelected ? 'true' : 'false'}
                    onClick={item.action} onMouseEnter={() => setSelectedIndex(index)}
                    className={`flex items-center justify-between px-3 py-2.5 rounded-xl cursor-pointer transition ${isSelected ? 'bg-surface-2 text-fg-editor font-medium' : 'text-fg-muted hover:text-fg-editor hover:bg-surface-2/60'}`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`p-1.5 rounded-lg bg-surface-2 border border-border-default ${item.iconColor || 'text-fg-muted'}`}><Icon className="w-4 h-4" /></div>
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-fg-editor flex items-center gap-2">
                          <span className="truncate">{item.title}</span>
                          {item.badge && <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-surface-3 text-fg-muted border border-border-default">{item.badge}</span>}
                        </div>
                        {item.subtitle && <div className="text-[11px] text-fg-muted truncate">{item.subtitle}</div>}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 ml-3">
                      {item.shortcut && <kbd className="px-1.5 py-0.5 text-[10px] font-mono text-fg-muted bg-surface-2 border border-border-default rounded">{item.shortcut}</kbd>}
                      {isSelected && <ArrowRight className="w-3.5 h-3.5 text-workbench-accent" />}
                    </div>
                  </div>
                </React.Fragment>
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
        </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
