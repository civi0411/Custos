import React, { useEffect, useState } from 'react';
import { Blocks, Compass, Cpu, Layers, Plug, Smartphone } from 'lucide-react';
import { useAppContext } from '@/context/AppContext';
import { ManagementHubShell } from '../ManagementHubShell';
import { CloudProvidersUnifiedPane } from '../ai-setup/CloudProvidersUnifiedPane';
import { LocalAiUnifiedPane } from '../ai-setup/LocalAiUnifiedPane';
import { McpServersPane } from '../settings/McpServersPane';
import { DaemonPane } from '../settings/DaemonPane';
import { SetupOverviewPane } from './SetupOverviewPane';
import { WorkbenchTopicOnboardingCard } from './WorkbenchTopicOnboardingCard';

export type SetupTab = 'overview' | 'workbenches' | 'ai-accounts' | 'runtimes' | 'extensions' | 'companion';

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
  const { openPlugins, openSkills } = useAppContext();
  const [activeTab, setActiveTab] = useState<SetupTab>('overview');
  const [readiness, setReadiness] = useState<{ ready: number; total: number } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const raw = (initialTab || 'overview').toLowerCase();
    if (['workbenches', 'topics'].includes(raw)) {
      setActiveTab('workbenches');
    } else if (['providers', 'cloud', 'connections', 'oauth', 'ai-accounts'].includes(raw)) {
      setActiveTab('ai-accounts');
    } else if (['local', 'runtime', 'runtimes', 'models'].includes(raw)) {
      setActiveTab('runtimes');
    } else if (['tools', 'mcp', 'plugins', 'skills', 'extensions'].includes(raw)) {
      setActiveTab('extensions');
    } else if (['companion', 'mobile', 'daemon', 'sync', 'diagnostics'].includes(raw)) {
      setActiveTab('companion');
    } else {
      setActiveTab('overview');
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <ManagementHubShell
      title="Setup & Environment"
      badge={
        readiness ? (
          <span className="rounded-full border border-border-subtle bg-surface-2 px-2 py-0.5 font-mono text-[10px] font-medium text-fg-muted">
            {readiness.ready}/{readiness.total} ready
          </span>
        ) : undefined
      }
      embedded={embedded}
      closeLabel="Close setup"
      onClose={onClose}
      navAriaLabel="Setup sections"
      groups={[
        {
          label: 'Overview',
          items: [
            { id: 'overview', label: 'Checklist', icon: Compass },
            { id: 'workbenches', label: 'Workbenches', icon: Blocks },
          ],
        },
        {
          label: 'AI & Models',
          items: [
            { id: 'ai-accounts', label: 'Cloud AI', icon: Plug },
            { id: 'runtimes', label: 'Local Models', icon: Cpu },
          ],
        },
        {
          label: 'Tools & Sync',
          items: [
            { id: 'extensions', label: 'Tools & MCP', icon: Layers },
            { id: 'companion', label: 'Gateway & Mobile', icon: Smartphone },
          ],
        },
      ]}
      activeId={activeTab}
      onSelect={(id) => setActiveTab(id as SetupTab)}
    >
      {activeTab === 'overview' && (
        <SetupOverviewPane
          onSelectTab={(tab) => setActiveTab(tab)}
          onReadinessChange={(ready, total) => setReadiness({ ready, total })}
        />
      )}

      {activeTab === 'workbenches' && <WorkbenchTopicOnboardingCard onShowToast={onShowToast} />}

      {activeTab === 'ai-accounts' && <CloudProvidersUnifiedPane onShowToast={onShowToast} />}

      {activeTab === 'runtimes' && <LocalAiUnifiedPane onShowToast={onShowToast} />}

      {activeTab === 'extensions' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-fg-editor">Tools &amp; MCP</h2>
              <p className="mt-1 text-xs text-fg-muted">
                MCP servers, runtime plugins, and workflow skills.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={openPlugins}
                className="rounded-lg border border-border-muted bg-surface-1 px-2.5 py-1.5 text-xs font-medium text-fg-editor hover:bg-surface-2 transition cursor-pointer"
              >
                Plugins
              </button>
              <button
                type="button"
                onClick={openSkills}
                className="rounded-lg border border-border-muted bg-surface-1 px-2.5 py-1.5 text-xs font-medium text-fg-editor hover:bg-surface-2 transition cursor-pointer"
              >
                Skills
              </button>
            </div>
          </div>
          <McpServersPane onShowToast={onShowToast} />
        </div>
      )}

      {activeTab === 'companion' && <DaemonPane />}
    </ManagementHubShell>
  );
};
