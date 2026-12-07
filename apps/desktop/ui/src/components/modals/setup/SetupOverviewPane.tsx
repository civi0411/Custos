import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Circle,
  Cpu,
  FolderGit2,
  GitBranch,
  Layers,
  Loader2,
  RefreshCw,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { githubClient } from '@/api/github_client';
import { useAppContext } from '@/context/AppContext';
import type { SetupTab } from './SetupHubModal';
import { WorkbenchTopicOnboardingCard } from './WorkbenchTopicOnboardingCard';

interface SetupOverviewPaneProps {
  onSelectTab: (tab: SetupTab) => void;
  onShowToast: (msg: string) => void;
  onReadinessChange?: (readyCount: number, total: number) => void;
}

interface ReadinessSnapshot {
  githubAuthenticated: boolean;
  githubLogin?: string | null;
  githubScopesCount: number;
  aiConfigured: boolean;
  aiSummary: string;
  workspacesCount: number;
  mcpEnabledCount: number;
  pairedDevicesCount: number;
}

export const SetupOverviewPane: React.FC<SetupOverviewPaneProps> = ({
  onSelectTab,
  onShowToast,
  onReadinessChange,
}) => {
  const { workspaces, setIsOpenProjectOpen, handleGitHubLogin } = useAppContext();
  const [snapshot, setSnapshot] = useState<ReadinessSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [activating, setActivating] = useState(false);

  const probe = useCallback(async () => {
    setLoading(true);
    try {
      const [ghOverview, llmStatus, mcpRes, pairing] = await Promise.all([
        githubClient.getOverview().catch(() => null),
        daemonClient.checkLlmStatus().catch(() => null),
        daemonClient.listMcpServers().catch(() => ({ servers: [] as any[] })),
        daemonClient.listMobilePairingDevices().catch(() => ({ devices: [] })),
      ]);

      const activeAccount =
        ghOverview?.accounts?.find((a: { active?: boolean }) => a.active) || ghOverview?.accounts?.[0];
      const activeWorkspaces = workspaces.filter((w) => w.status !== 'archived').length;
      const enabledMcp = (mcpRes.servers || []).filter((s: any) => s.enabled).length;
      const pairedDevices = (pairing.devices || []).filter((d: any) => !d.revoked).length;
      const aiConfigured = Boolean((llmStatus as any)?.configured);
      const aiProviderCount = Number((llmStatus as any)?.configured_count || (aiConfigured ? 1 : 0));

      const next: ReadinessSnapshot = {
        githubAuthenticated: Boolean(ghOverview?.authenticated),
        githubLogin: ghOverview?.viewer?.login ?? null,
        githubScopesCount: activeAccount?.scopes?.length ?? 0,
        aiConfigured,
        aiSummary: aiConfigured
          ? `${aiProviderCount} AI ${aiProviderCount === 1 ? 'provider' : 'providers'} connected`
          : 'No cloud or local model connected yet',
        workspacesCount: activeWorkspaces,
        mcpEnabledCount: enabledMcp,
        pairedDevicesCount: pairedDevices,
      };
      setSnapshot(next);

      const readyCount = [
        next.githubAuthenticated,
        next.aiConfigured,
        next.workspacesCount > 0,
        next.mcpEnabledCount > 0,
        next.pairedDevicesCount > 0,
      ].filter(Boolean).length;
      onReadinessChange?.(readyCount, 5);
    } finally {
      setLoading(false);
    }
  }, [workspaces, onReadinessChange]);

  useEffect(() => {
    void probe();
  }, [probe]);

  const handleQuickActivateGitHub = async () => {
    setActivating(true);
    try {
      const res = await githubClient.activateDefaults('github.com');
      await handleGitHubLogin({ username: res.account.user });
      onShowToast(`Linked @${res.account.user} and activated GitHub integrations`);
      await probe();
    } catch (err: any) {
      onShowToast(err?.message || 'Could not activate GitHub links');
    } finally {
      setActivating(false);
    }
  };

  if (loading && !snapshot) {
    return (
      <div className="flex items-center justify-center gap-2 py-12 text-xs text-fg-muted">
        <Loader2 className="size-4 animate-spin" />
        Running environment setup checks…
      </div>
    );
  }

  const steps = [
    {
      id: 'github' as const,
      icon: GitBranch,
      title: 'GitHub Account & Repositories',
      done: Boolean(snapshot?.githubAuthenticated),
      detail: snapshot?.githubAuthenticated
        ? `Signed in as @${snapshot.githubLogin} (${snapshot.githubScopesCount} scopes)`
        : 'Connect GitHub CLI to unlock PRs, Issues, Actions, and 1-click cloning',
      cta: snapshot?.githubAuthenticated ? 'Manage GitHub' : 'Connect GitHub',
      onClick: () => onSelectTab('github'),
    },
    {
      id: 'models' as const,
      icon: Cpu,
      title: 'AI Models & Providers',
      done: Boolean(snapshot?.aiConfigured),
      detail: snapshot?.aiSummary || 'Connect Cloud API keys, OAuth (incl. Copilot), or Local GGUF models',
      cta: snapshot?.aiConfigured ? 'Configure Models' : 'Add Provider',
      onClick: () => onSelectTab('models'),
    },
    {
      id: 'workspaces' as const,
      icon: FolderGit2,
      title: 'Local & GitHub Workspaces',
      done: (snapshot?.workspacesCount ?? 0) > 0,
      detail:
        (snapshot?.workspacesCount ?? 0) > 0
          ? `${snapshot?.workspacesCount} active ${snapshot?.workspacesCount === 1 ? 'workspace' : 'workspaces'} ready`
          : 'Open a local folder or clone directly from GitHub',
      cta: 'Open / Clone Repo',
      onClick: () => setIsOpenProjectOpen(true),
    },
    {
      id: 'extensions' as const,
      icon: Layers,
      title: 'Tools, MCP & Workbenches',
      done: (snapshot?.mcpEnabledCount ?? 0) > 0,
      detail:
        (snapshot?.mcpEnabledCount ?? 0) > 0
          ? `${snapshot?.mcpEnabledCount} MCP ${snapshot?.mcpEnabledCount === 1 ? 'server' : 'servers'} active`
          : 'Enable GitHub MCP, plugins, skills, and domain workbenches',
      cta: 'Manage Extensions',
      onClick: () => onSelectTab('extensions'),
    },
    {
      id: 'companion' as const,
      icon: Smartphone,
      title: 'Mobile Companion Sync',
      done: (snapshot?.pairedDevicesCount ?? 0) > 0,
      detail:
        (snapshot?.pairedDevicesCount ?? 0) > 0
          ? `${snapshot?.pairedDevicesCount} paired mobile ${snapshot?.pairedDevicesCount === 1 ? 'device' : 'devices'}`
          : 'Pair Custos Mobile over local Wi-Fi or Tailscale',
      cta: 'Pair Mobile',
      onClick: () => onSelectTab('companion'),
    },
  ];

  const completed = steps.filter((s) => s.done).length;

  return (
    <div className="space-y-5">
      <WorkbenchTopicOnboardingCard onShowToast={onShowToast} />

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-fg-editor">Environment Setup Checklist</h2>
          <p className="mt-1 text-xs text-fg-muted">
            Connect your accounts, models, tools, and companion devices here. App behavior and visual preferences live separately in Settings.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void probe()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-border-muted bg-surface-1 px-2.5 py-1.5 text-xs text-fg-muted hover:bg-surface-2 hover:text-fg-editor transition cursor-pointer"
        >
          <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
          Re-check
        </button>
      </div>

      {/* Progress Banner */}
      <div className="rounded-xl border border-border-muted bg-surface-1 p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1.5 flex-1 min-w-[220px]">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-fg-editor">Workspace Readiness</span>
            <span className="font-mono text-fg-muted">
              {completed} / {steps.length} configured
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-surface-2">
            <div
              className="h-full rounded-full bg-workbench-accent transition-all duration-300"
              style={{ width: `${Math.round((completed / steps.length) * 100)}%` }}
            />
          </div>
        </div>
        {snapshot?.githubAuthenticated && (
          <button
            type="button"
            disabled={activating}
            onClick={() => void handleQuickActivateGitHub()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-workbench-accent px-3 py-1.5 text-xs font-medium text-on-accent hover:opacity-90 transition cursor-pointer disabled:opacity-50"
          >
            {activating ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
            Activate All GitHub Links
          </button>
        )}
      </div>

      {/* Checklist Cards */}
      <div className="space-y-2.5">
        {steps.map(({ id, icon: Icon, title, done, detail, cta, onClick }) => (
          <div
            key={id}
            className="flex items-center justify-between gap-4 rounded-xl border border-border-muted bg-surface-1 px-4 py-3.5 hover:border-border-default transition"
          >
            <div className="flex items-start gap-3 min-w-0">
              {done ? (
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-task-active" />
              ) : (
                <Circle className="mt-0.5 size-4 shrink-0 text-fg-subtle" />
              )}
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs font-semibold text-fg-editor">
                  <Icon className="size-3.5 text-fg-muted shrink-0" />
                  <span>{title}</span>
                </div>
                <p className="mt-0.5 text-[11px] text-fg-muted">{detail}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClick}
              className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-border-muted bg-canvas px-3 py-1.5 text-xs font-medium text-fg-editor hover:bg-surface-2 transition cursor-pointer"
            >
              {cta}
              <ArrowRight className="size-3" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};
