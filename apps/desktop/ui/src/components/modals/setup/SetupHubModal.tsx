import React, { useEffect, useState } from 'react';
import {
  Compass,
  Cpu,
  GitBranch,
  Layers,
  Plug,
  Settings,
  Smartphone,
  X,
} from 'lucide-react';
import { useAppContext } from '@/context/AppContext';
import { CloudProvidersUnifiedPane } from '../ai-setup/CloudProvidersUnifiedPane';
import { LocalAiUnifiedPane } from '../ai-setup/LocalAiUnifiedPane';
import { McpServersPane } from '../settings/McpServersPane';
import { DaemonPane } from '../settings/DaemonPane';
import { SetupOverviewPane } from './SetupOverviewPane';
import { GitHubSetupPane } from './GitHubSetupPane';

export type SetupTab = 'overview' | 'github' | 'models' | 'extensions' | 'companion';

export interface SetupHubModalProps {
  isOpen: boolean;
  embedded?: boolean;
  initialTab?: string;
  onClose: () => void;
  onShowToast: (msg: string) => void;
}

export const SetupHubModal: React.FC<SetupHubModalProps> = ({
  isOpen,
  embedded = false,
  initialTab = 'overview',
  onClose,
  onShowToast,
}) => {
  const { openSettings, openPlugins, openSkills } = useAppContext();
  const [activeTab, setActiveTab] = useState<SetupTab>('overview');
  const [modelsSubTab, setModelsSubTab] = useState<'cloud' | 'local'>('cloud');
  const [readiness, setReadiness] = useState<{ ready: number; total: number } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const raw = (initialTab || 'overview').toLowerCase();
    if (['github', 'account', 'repos'].includes(raw)) {
      setActiveTab('github');
    } else if (['providers', 'cloud', 'models', 'connections', 'oauth'].includes(raw)) {
      setActiveTab('models');
      setModelsSubTab('cloud');
    } else if (['local', 'runtime'].includes(raw)) {
      setActiveTab('models');
      setModelsSubTab('local');
    } else if (['tools', 'mcp', 'plugins', 'skills', 'extensions'].includes(raw)) {
      setActiveTab('extensions');
    } else if (['companion', 'mobile', 'daemon', 'sync', 'diagnostics'].includes(raw)) {
      setActiveTab('companion');
    } else {
      setActiveTab('overview');
    }
  }, [isOpen, initialTab]);

  if (!isOpen) return null;

  const navItems: Array<{ id: SetupTab; label: string; caption: string; icon: React.ElementType }> = [
    { id: 'overview', label: 'Checklist', caption: 'Environment doctor', icon: Compass },
    { id: 'github', label: 'GitHub', caption: 'Account, repos & PRs', icon: GitBranch },
    { id: 'models', label: 'AI Models', caption: 'Cloud, OAuth & Local', icon: Plug },
    { id: 'extensions', label: 'Tools & MCP', caption: 'Servers, skills & packs', icon: Layers },
    { id: 'companion', label: 'Mobile & Sync', caption: 'Pairing & host health', icon: Smartphone },
  ];

  return (
    <div
      role={embedded ? undefined : 'dialog'}
      aria-modal={embedded ? undefined : true}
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
            : 'flex h-[680px] max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[var(--color-border-default)] bg-[var(--color-canvas)] shadow-2xl'
        }
      >
        {/* Dedicated Setup Hub Header */}
        <header className="flex h-12 shrink-0 items-center justify-between border-b border-[var(--color-border-muted)] bg-[var(--color-surface-1)] px-5">
          <div className="flex items-center gap-2.5">
            <h1 className="text-sm font-semibold text-[var(--color-editor-fg)]">Setup &amp; Connections</h1>
            {readiness && (
              <span className="rounded-full border border-border-subtle bg-surface-2 px-2 py-0.5 font-mono text-[10px] font-medium text-fg-muted">
                {readiness.ready}/{readiness.total} ready
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => openSettings('general')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border-muted bg-canvas px-2.5 py-1 text-[11px] font-medium text-fg-muted hover:bg-surface-2 hover:text-fg-editor transition cursor-pointer"
            >
              <Settings className="size-3" />
              App Settings
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close setup"
              className="rounded-md p-1.5 text-[var(--color-fg-muted)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-editor-fg)] transition cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        <div className="flex min-h-0 flex-1">
          {/* Setup Left Rail */}
          <nav
            aria-label="Setup sections"
            className="w-60 shrink-0 border-r border-[var(--color-border-muted)] bg-[var(--color-surface-1)] p-3 flex flex-col justify-between overflow-y-auto"
          >
            <div className="space-y-1">
              <div className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--color-fg-subtle)] font-mono">
                Workspace Setup
              </div>
              {navItems.map(({ id, label, caption, icon: Icon }) => {
                const active = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setActiveTab(id)}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition cursor-pointer ${
                      active
                        ? 'bg-[var(--color-surface-2)] text-[var(--color-editor-fg)] shadow-xs ring-1 ring-inset ring-border-subtle'
                        : 'text-[var(--color-fg-muted)] hover:bg-[var(--color-surface-2)]/60 hover:text-[var(--color-editor-fg)]'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-medium leading-tight">{label}</div>
                      <div className="truncate text-[10px] text-fg-subtle mt-0.5">{caption}</div>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="mt-4 rounded-xl border border-border-subtle bg-canvas p-3 text-[11px] text-fg-muted space-y-1.5">
              <div className="font-semibold text-fg-editor">Looking for preferences?</div>
              <p className="leading-4">
                Theme, scale, shortcuts, storage, and approvals live in App Settings.
              </p>
              <button
                type="button"
                onClick={() => openSettings('general')}
                className="text-xs font-medium text-fg-editor underline underline-offset-2 hover:opacity-80 cursor-pointer"
              >
                Open Settings →
              </button>
            </div>
          </nav>

          {/* Setup Content Pane */}
          <div className="min-w-0 flex-1 flex flex-col overflow-hidden">
            {activeTab === 'models' ? (
              <div className="flex flex-col flex-1 min-h-0">
                <div className="flex items-center gap-1 border-b border-[var(--color-border-muted)] bg-[var(--color-surface-1)]/50 px-6 pt-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => setModelsSubTab('cloud')}
                    className={`flex items-center gap-2 px-4 py-2 text-xs font-medium border-b-2 transition cursor-pointer ${
                      modelsSubTab === 'cloud'
                        ? 'border-[var(--color-accent)] text-[var(--color-editor-fg)]'
                        : 'border-transparent text-[var(--color-fg-muted)] hover:text-[var(--color-editor-fg)]'
                    }`}
                  >
                    <Plug className="h-3.5 w-3.5" />
                    Cloud API Keys &amp; OAuth
                  </button>
                  <button
                    type="button"
                    onClick={() => setModelsSubTab('local')}
                    className={`flex items-center gap-2 px-4 py-2 text-xs font-medium border-b-2 transition cursor-pointer ${
                      modelsSubTab === 'local'
                        ? 'border-[var(--color-accent)] text-[var(--color-editor-fg)]'
                        : 'border-transparent text-[var(--color-fg-muted)] hover:text-[var(--color-editor-fg)]'
                    }`}
                  >
                    <Cpu className="h-3.5 w-3.5" />
                    Local AI &amp; Runtimes
                  </button>
                </div>
                <div className="flex-1 min-h-0 overflow-y-auto p-6">
                  {modelsSubTab === 'cloud' ? (
                    <CloudProvidersUnifiedPane onShowToast={onShowToast} />
                  ) : (
                    <LocalAiUnifiedPane onShowToast={onShowToast} />
                  )}
                </div>
              </div>
            ) : (
              <div className="min-w-0 flex-1 overflow-y-auto p-6">
                {activeTab === 'overview' && (
                  <SetupOverviewPane
                    onSelectTab={(tab) => setActiveTab(tab)}
                    onShowToast={onShowToast}
                    onReadinessChange={(ready, total) => setReadiness({ ready, total })}
                  />
                )}

                {activeTab === 'github' && (
                  <GitHubSetupPane
                    onOpenModelsOAuth={() => {
                      setActiveTab('models');
                      setModelsSubTab('cloud');
                    }}
                    onShowToast={onShowToast}
                  />
                )}

                {activeTab === 'extensions' && (
                  <div className="space-y-6">
                    <div>
                      <h2 className="text-sm font-semibold text-fg-editor">Tools, MCP &amp; Extensions</h2>
                      <p className="mt-1 text-xs text-fg-muted">
                        Configure Model Context Protocol (MCP) servers, runtime plugins, and workflow skills.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={openPlugins}
                        className="rounded-lg border border-border-muted bg-surface-1 px-3 py-1.5 text-xs font-medium text-fg-editor hover:bg-surface-2 transition cursor-pointer"
                      >
                        Inspect Runtime Plugins
                      </button>
                      <button
                        type="button"
                        onClick={openSkills}
                        className="rounded-lg border border-border-muted bg-surface-1 px-3 py-1.5 text-xs font-medium text-fg-editor hover:bg-surface-2 transition cursor-pointer"
                      >
                        Browse Skills &amp; Bot Templates
                      </button>
                    </div>
                    <McpServersPane onShowToast={onShowToast} />
                  </div>
                )}

                {activeTab === 'companion' && <DaemonPane />}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
