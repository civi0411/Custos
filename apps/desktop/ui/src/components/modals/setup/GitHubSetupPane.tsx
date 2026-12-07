import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2, ExternalLink, FolderGit2, GitBranch, KeyRound, Link2, Loader2,
  PlugZap, RefreshCw, ShieldCheck, Sparkles, Unlink,
} from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { githubClient } from '@/api/github_client';
import { useAppContext } from '@/context/AppContext';
import type { GitHubOverviewResponse } from '@/types/domain/github';
import { GitHubReposBrowser } from './GitHubReposBrowser';

interface GitHubSetupPaneProps {
  onOpenModelsOAuth: () => void;
  onShowToast: (msg: string) => void;
  onRefreshParent?: () => void;
}

interface WorkspaceBindingRow {
  id: string; name: string; path: string;
  branch?: string | null; remoteUrl?: string;
  boundAccount?: { host: string; user: string } | null;
}

export const GitHubSetupPane: React.FC<GitHubSetupPaneProps> = ({ onOpenModelsOAuth, onShowToast, onRefreshParent }) => {
  const { workspaces, refreshWorkspaces, openGitHubAuth, handleGitHubLogin, handleGitHubLogout, userProfile } = useAppContext();

  const [overview, setOverview] = useState<GitHubOverviewResponse | null>(null);
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [workspaceRows, setWorkspaceRows] = useState<WorkspaceBindingRow[]>([]);
  const [copilotConnected, setCopilotConnected] = useState(false);
  const [githubMcp, setGithubMcp] = useState<{ id: string; enabled: boolean } | null>(null);
  const [loading, setLoading] = useState(true);
  const [activating, setActivating] = useState(false);
  const [gitName, setGitName] = useState('');
  const [gitEmail, setGitEmail] = useState('');
  const [savingIdentity, setSavingIdentity] = useState(false);
  const [busyWorkspaceId, setBusyWorkspaceId] = useState<string | null>(null);
  const [busyMcp, setBusyMcp] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, daemonSettings, mcpRes, copilotToken] = await Promise.all([
        githubClient.getOverview(),
        daemonClient.getSettings().catch(() => ({} as Record<string, string>)),
        daemonClient.listMcpServers().catch(() => ({ servers: [] as any[] })),
        daemonClient.models.getOAuthToken('copilot').catch(() => null),
      ]);
      setOverview(ov);
      setSettings(daemonSettings);
      setGitName(ov.git_identity?.name || ov.viewer?.name || ov.viewer?.login || '');
      setGitEmail(ov.git_identity?.email || ov.viewer?.email || '');
      setCopilotConnected(Boolean(copilotToken && (copilotToken as any).connected !== false));

      const ghMcp = (mcpRes.servers || []).find(
        (s: any) =>
          s.name?.toLowerCase().includes('github') ||
          String(s.args || '').toLowerCase().includes('server-github')
      );
      setGithubMcp(ghMcp ? { id: ghMcp.id, enabled: Boolean(ghMcp.enabled) } : null);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadWorkspaceBindings = useCallback(async () => {
    const uniqueGit: Array<{ id: string; name: string; path: string }> = [];
    const seenPaths = new Set<string>();
    for (const w of workspaces) {
      if (w.status === 'archived' || w.kind?.type !== 'git') continue;
      if (w.path.includes('.custos-worktrees') || /[\\/]\.custos[\\/]worktrees[\\/]/.test(w.path)) continue;
      const key = (w.kind.repo_path || w.path).replace(/\/+$/, '');
      if (seenPaths.has(key)) continue;
      seenPaths.add(key);
      uniqueGit.push({ id: w.id, name: w.name, path: w.path });
      if (uniqueGit.length >= 10) break;
    }
    const rows: WorkspaceBindingRow[] = [];
    for (const w of uniqueGit) {
      try {
        const info = await githubClient.getRepository(w.id);
        rows.push({
          id: w.id,
          name: w.name,
          path: w.path,
          branch: info.branch,
          remoteUrl: info.remotes?.[0]?.fetch_url,
          boundAccount: info.github_account ?? null,
        });
      } catch {
        rows.push({ id: w.id, name: w.name, path: w.path, boundAccount: null });
      }
    }
    setWorkspaceRows(rows);
  }, [workspaces]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    void loadWorkspaceBindings();
  }, [loadWorkspaceBindings]);

  const activeAccount = overview?.accounts?.find((a) => a.active) || overview?.accounts?.[0];

  const handleActivateAll = async () => {
    setActivating(true);
    try {
      const res = await githubClient.activateDefaults(activeAccount?.host || 'github.com');
      if (overview?.viewer?.login) {
        await handleGitHubLogin({
          username: overview.viewer.login,
          name: overview.viewer.name || undefined,
          avatar_url: overview.viewer.avatar_url || undefined,
        });
      }
      const boundCount = res.bound_workspaces.length + res.already_bound_count;
      onShowToast(
        `Activated GitHub (@${res.account.user}) across ${boundCount} ${boundCount === 1 ? 'workspace' : 'workspaces'}`
      );
      await Promise.all([loadAll(), loadWorkspaceBindings()]);
      onRefreshParent?.();
    } catch (err: any) {
      onShowToast(err?.message || 'Failed to activate GitHub defaults');
    } finally {
      setActivating(false);
    }
  };

  const handleToggleSetting = async (key: string, nextValue: boolean) => {
    const str = nextValue ? 'true' : 'false';
    setSettings((prev) => ({ ...prev, [key]: str }));
    try {
      const updated = await daemonClient.setSettings({ [key]: str });
      setSettings(updated);
    } catch (err: any) {
      onShowToast(err?.message || 'Failed to update GitHub preference');
    }
  };

  const handleToggleWorkspaceBind = async (row: WorkspaceBindingRow) => {
    if (!activeAccount && !row.boundAccount) return;
    setBusyWorkspaceId(row.id);
    try {
      const nextAccount = row.boundAccount
        ? null
        : { host: activeAccount!.host, user: activeAccount!.user };
      await githubClient.bindWorkspaceAccount(row.id, nextAccount);
      onShowToast(
        nextAccount
          ? `Bound ${row.name} to @${nextAccount.user}`
          : `Cleared GitHub binding for ${row.name}`
      );
      await loadWorkspaceBindings();
    } catch (err: any) {
      onShowToast(err?.message || 'Could not update repository binding');
    } finally {
      setBusyWorkspaceId(null);
    }
  };

  const handleToggleGithubMcp = async () => {
    setBusyMcp(true);
    try {
      if (githubMcp) {
        await daemonClient.toggleMcpServer(githubMcp.id, !githubMcp.enabled);
        onShowToast(githubMcp.enabled ? 'Disabled GitHub MCP server' : 'Enabled GitHub MCP server');
      } else {
        await daemonClient.saveMcpServer({
          id: 'mcp-github-official',
          name: 'GitHub',
          transport: 'stdio',
          command: 'npx',
          args: ['-y', '@modelcontextprotocol/server-github'],
          env: {},
          enabled: true,
        });
        onShowToast('Activated GitHub MCP server');
      }
      await loadAll();
    } catch (err: any) {
      onShowToast(err?.message || 'Could not update GitHub MCP server');
    } finally {
      setBusyMcp(false);
    }
  };

  const handleSaveIdentity = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingIdentity(true);
    try {
      await githubClient.setGitIdentity(gitName, gitEmail);
      onShowToast('Saved global Git author identity');
      await loadAll();
    } catch (err: any) {
      onShowToast(err?.message || 'Failed to save Git identity');
    } finally {
      setSavingIdentity(false);
    }
  };

  if (loading && !overview) {
    return (
      <div className="flex items-center gap-2 py-12 justify-center text-xs text-fg-muted">
        <Loader2 className="size-4 animate-spin" />
        Detecting GitHub accounts and repository connections…
      </div>
    );
  }

  const coreRate = overview?.rate_limit?.core;
  const ratePct = coreRate && coreRate.limit > 0 ? Math.round((coreRate.remaining / coreRate.limit) * 100) : null;

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-fg-editor">GitHub Account &amp; Integrations</h2>
          <p className="mt-1 text-xs text-fg-muted">
            Link your GitHub account via <code className="font-mono text-fg-editor">gh</code> CLI and activate repository bindings, Pull Requests, Issues, CI checks, and remote sync.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-border-muted bg-surface-1 px-2.5 py-1.5 text-xs text-fg-muted hover:bg-surface-2 hover:text-fg-editor transition cursor-pointer"
        >
          <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
          Re-check
        </button>
      </div>

      {/* 1. Account Identity Card */}
      <div className="rounded-xl border border-border-muted bg-surface-1 p-4 space-y-4">
        {overview?.authenticated && overview.viewer ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                {overview.viewer.avatar_url ? (
                  <img
                    src={overview.viewer.avatar_url}
                    alt={overview.viewer.login}
                    className="size-11 rounded-full border border-border-subtle object-cover shrink-0"
                  />
                ) : (
                  <div className="flex size-11 items-center justify-center rounded-full bg-surface-2 text-sm font-semibold text-fg-editor">
                    {overview.viewer.login.slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-semibold text-fg-editor">
                      {overview.viewer.name || overview.viewer.login}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-task-active/15 px-2 py-0.5 text-[10px] font-medium text-task-active">
                      <CheckCircle2 className="size-3" />
                      Connected
                    </span>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-fg-muted">
                    <span className="font-mono text-fg-editor">@{overview.viewer.login}</span>
                    {activeAccount?.host && <span>· {activeAccount.host}</span>}
                    {activeAccount?.git_protocol && <span>· {activeAccount.git_protocol.toUpperCase()}</span>}
                    {overview.gh_version && <span className="text-[11px] text-fg-subtle">· {overview.gh_version}</span>}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={activating}
                  onClick={() => void handleActivateAll()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-workbench-accent px-3 py-1.5 text-xs font-medium text-on-accent hover:opacity-90 transition cursor-pointer disabled:opacity-50"
                >
                  {activating ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
                  {activating ? 'Activating…' : 'Activate All GitHub Links'}
                </button>
                <button
                  type="button"
                  onClick={openGitHubAuth}
                  className="rounded-lg border border-border-muted bg-canvas px-3 py-1.5 text-xs font-medium text-fg-editor hover:bg-surface-2 transition cursor-pointer"
                >
                  Add / Re-auth
                </button>
                {userProfile?.isAuthenticated && (
                  <button
                    type="button"
                    onClick={handleGitHubLogout}
                    className="rounded-lg border border-border-muted px-2.5 py-1.5 text-xs text-fg-muted hover:text-task-failed hover:border-task-failed/40 transition cursor-pointer"
                    title="Hide GitHub profile from Custos UI"
                  >
                    Hide in UI
                  </button>
                )}
              </div>
            </div>

            {/* Scopes & Rate Limit Row */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle pt-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-medium text-fg-muted mr-1">Scopes:</span>
                {(activeAccount?.scopes ?? []).length > 0 ? (
                  activeAccount!.scopes!.map((scope) => (
                    <span
                      key={scope}
                      className="rounded-md border border-border-subtle bg-canvas px-2 py-0.5 font-mono text-[10px] text-fg-editor"
                    >
                      {scope}
                    </span>
                  ))
                ) : (
                  <span className="text-[11px] text-fg-subtle">Default keyring scopes</span>
                )}
              </div>
              {coreRate && (
                <div className="flex items-center gap-2 text-[11px] text-fg-muted">
                  <span>API quota:</span>
                  <span className="font-mono font-medium text-fg-editor">
                    {coreRate.remaining.toLocaleString()} / {coreRate.limit.toLocaleString()}
                  </span>
                  {ratePct !== null && (
                    <div className="h-1.5 w-16 overflow-hidden rounded-full bg-surface-2">
                      <div
                        className="h-full rounded-full bg-task-active"
                        style={{ width: `${Math.max(4, Math.min(100, ratePct))}%` }}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-sm font-semibold text-fg-editor">
                {overview?.installed ? 'Sign in to your GitHub account' : 'GitHub CLI (gh) not detected'}
              </div>
              <p className="mt-1 text-xs text-fg-muted">
                {overview?.installed
                  ? 'Authenticate once with GitHub CLI to unlock PRs, Issues, Actions status, repository cloning, and remote Git sync.'
                  : 'Install GitHub CLI (brew install gh) to connect your GitHub account. Local Git and worktrees still work offline.'}
              </p>
            </div>
            <button
              type="button"
              onClick={openGitHubAuth}
              className="inline-flex items-center gap-1.5 rounded-lg bg-workbench-accent px-3.5 py-2 text-xs font-medium text-on-accent hover:opacity-90 transition cursor-pointer"
            >
              <KeyRound className="size-3.5" />
              Connect GitHub Account
            </button>
          </div>
        )}
      </div>

      {/* 2. Available GitHub Capabilities */}
      <div className="space-y-2.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-fg-subtle font-mono">
          Active GitHub Capabilities
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {[
            {
              key: 'github.auto_bind_workspaces',
              title: 'Workspace Account Binding',
              desc: 'Bind GitHub repositories to your active CLI account for authenticated remote ops.',
              defaultOn: true,
            },
            {
              key: 'github.pr_checks_enabled',
              title: 'PRs, Issues & Actions Checks',
              desc: 'Inspect open Pull Requests, Issues, and workflow runs directly inside Coding Workbench.',
              defaultOn: true,
            },
            {
              key: 'github.remote_sync_enabled',
              title: 'Remote Git Sync (Fetch / Pull / Push)',
              desc: 'Enable guarded remote Fetch, fast-forward Pull, and Push across Desktop & Mobile.',
              defaultOn: true,
            },
          ].map((item) => {
            const enabled =
              settings[item.key] !== undefined ? settings[item.key] === 'true' : item.defaultOn;
            return (
              <label
                key={item.key}
                className="flex items-start justify-between gap-3 rounded-xl border border-border-muted bg-surface-1 p-3.5 cursor-pointer hover:border-border-default transition"
              >
                <div>
                  <div className="text-xs font-semibold text-fg-editor">{item.title}</div>
                  <div className="mt-1 text-[11px] leading-4 text-fg-muted">{item.desc}</div>
                </div>
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) => void handleToggleSetting(item.key, e.target.checked)}
                  className="mt-0.5 size-4 rounded border-border-default accent-[var(--color-workbench-accent)] cursor-pointer"
                />
              </label>
            );
          })}

          {/* GitHub Copilot AI Card */}
          <div className="flex items-start justify-between gap-3 rounded-xl border border-border-muted bg-surface-1 p-3.5">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-fg-editor">
                GitHub Copilot Models
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                    copilotConnected
                      ? 'bg-task-active/15 text-task-active'
                      : 'bg-surface-2 text-fg-muted'
                  }`}
                >
                  {copilotConnected ? 'Linked' : 'Not linked'}
                </span>
              </div>
              <div className="mt-1 text-[11px] leading-4 text-fg-muted">
                Use your GitHub Copilot subscription via Device Flow OAuth for AI chat &amp; coding.
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenModelsOAuth}
              className="shrink-0 rounded-lg border border-border-muted bg-canvas px-2.5 py-1 text-[11px] font-medium text-fg-editor hover:bg-surface-2 transition cursor-pointer"
            >
              {copilotConnected ? 'Manage' : 'Link Copilot'}
            </button>
          </div>

          {/* GitHub MCP Server Card */}
          <div className="flex items-start justify-between gap-3 rounded-xl border border-border-muted bg-surface-1 p-3.5 md:col-span-2">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-fg-editor">
                <PlugZap className="size-3.5 text-fg-muted" />
                GitHub MCP Server
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                    githubMcp?.enabled
                      ? 'bg-task-active/15 text-task-active'
                      : 'bg-surface-2 text-fg-muted'
                  }`}
                >
                  {githubMcp?.enabled ? 'Active' : githubMcp ? 'Disabled' : 'Not installed'}
                </span>
              </div>
              <div className="mt-1 text-[11px] text-fg-muted">
                Expose GitHub API tools (<code className="font-mono">@modelcontextprotocol/server-github</code>) directly to agents.
              </div>
            </div>
            <button
              type="button"
              disabled={busyMcp}
              onClick={() => void handleToggleGithubMcp()}
              className="shrink-0 rounded-lg border border-border-muted bg-canvas px-3 py-1.5 text-xs font-medium text-fg-editor hover:bg-surface-2 transition cursor-pointer disabled:opacity-50"
            >
              {busyMcp
                ? 'Updating…'
                : githubMcp?.enabled
                  ? 'Disable'
                  : githubMcp
                    ? 'Enable'
                    : 'Install & Enable'}
            </button>
          </div>
        </div>
      </div>

      {/* 3. Workspace GitHub Bindings */}
      {workspaceRows.length > 0 && (
        <div className="space-y-2.5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-fg-subtle font-mono">
            Repository Account Bindings
          </h3>
          <div className="divide-y divide-border-subtle rounded-xl border border-border-muted bg-surface-1">
            {workspaceRows.map((row) => (
              <div key={row.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <FolderGit2 className="size-3.5 shrink-0 text-fg-muted" />
                    <span className="truncate text-xs font-semibold text-fg-editor">{row.name}</span>
                    {row.branch && (
                      <span className="inline-flex items-center gap-1 rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] text-fg-muted">
                        <GitBranch className="size-2.5" />
                        {row.branch}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 truncate font-mono text-[10.5px] text-fg-subtle">
                    {row.remoteUrl || row.path}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {row.boundAccount ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-task-active/15 px-2 py-0.5 text-[10px] font-medium text-task-active">
                      <ShieldCheck className="size-3" />@{row.boundAccount.user}
                    </span>
                  ) : (
                    <span className="text-[11px] text-fg-subtle">Unbound</span>
                  )}
                  <button
                    type="button"
                    disabled={busyWorkspaceId === row.id || (!activeAccount && !row.boundAccount)}
                    onClick={() => void handleToggleWorkspaceBind(row)}
                    className="inline-flex items-center gap-1 rounded-lg border border-border-muted bg-canvas px-2.5 py-1 text-[11px] font-medium text-fg-editor hover:bg-surface-2 transition cursor-pointer disabled:opacity-50"
                  >
                    {row.boundAccount ? <Unlink className="size-3" /> : <Link2 className="size-3" />}
                    {row.boundAccount ? 'Unbind' : activeAccount ? `Bind @${activeAccount.user}` : 'Bind'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4. Git Author Identity */}
      <form onSubmit={handleSaveIdentity} className="rounded-xl border border-border-muted bg-surface-1 p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-xs font-semibold text-fg-editor">Git Commit Identity</h3>
            <p className="mt-0.5 text-[11px] text-fg-muted">
              Global <code className="font-mono">user.name</code> and <code className="font-mono">user.email</code> used for commits on this machine.
            </p>
          </div>
          <button
            type="submit"
            disabled={savingIdentity}
            className="rounded-lg border border-border-muted bg-canvas px-3 py-1.5 text-xs font-medium text-fg-editor hover:bg-surface-2 transition cursor-pointer disabled:opacity-50"
          >
            {savingIdentity ? 'Saving…' : 'Save Identity'}
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            type="text"
            value={gitName}
            onChange={(e) => setGitName(e.target.value)}
            placeholder="Git user.name"
            className="rounded-lg border border-border-muted bg-canvas px-3 py-1.5 text-xs text-fg-editor focus:border-[var(--color-border-focus)] focus:outline-none"
          />
          <input
            type="email"
            value={gitEmail}
            onChange={(e) => setGitEmail(e.target.value)}
            placeholder="Git user.email"
            className="rounded-lg border border-border-muted bg-canvas px-3 py-1.5 text-xs text-fg-editor focus:border-[var(--color-border-focus)] focus:outline-none"
          />
        </div>
      </form>

      {/* 5. Repositories Browser & Direct Clone */}
      {overview?.authenticated && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-fg-subtle font-mono">
              Clone from Your GitHub Account
            </h3>
            {overview.viewer?.html_url && (
              <a
                href={overview.viewer.html_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[11px] text-fg-muted hover:text-fg-editor"
              >
                Open profile <ExternalLink className="size-3" />
              </a>
            )}
          </div>
          <GitHubReposBrowser
            defaultCloneDir={settings['general.default_clone_dir'] || '~/Projects'}
            onShowToast={onShowToast}
            onCloned={() => {
              void refreshWorkspaces();
              void loadAll();
            }}
          />
        </div>
      )}
    </div>
  );
};
