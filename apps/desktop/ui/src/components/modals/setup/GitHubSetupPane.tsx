import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, FolderGit2, GitBranch, KeyRound, Link2, RefreshCw, ShieldCheck, Unlink } from 'lucide-react';
import { githubClient } from '@/api/github_client';
import { useAppContext } from '@/context/AppContext';
import type { GitHubOverviewResponse } from '@/types/domain/github';

interface GitHubSetupPaneProps {
  onOpenModelsOAuth?: () => void;
  onShowToast: (msg: string) => void;
  onRefreshParent?: () => void;
}

interface WorkspaceBindingRow {
  id: string;
  name: string;
  path: string;
  branch?: string | null;
  remoteUrl?: string;
  boundAccount?: { host: string; user: string } | null;
}

export const GitHubSetupPane: React.FC<GitHubSetupPaneProps> = ({ onShowToast, onRefreshParent }) => {
  const { workspaces, openGitHubAuth, handleGitHubLogout, userProfile } = useAppContext();

  const [overview, setOverview] = useState<GitHubOverviewResponse | null>(null);
  const [workspaceRows, setWorkspaceRows] = useState<WorkspaceBindingRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [gitName, setGitName] = useState('');
  const [gitEmail, setGitEmail] = useState('');
  const [savingIdentity, setSavingIdentity] = useState(false);
  const [busyWorkspaceId, setBusyWorkspaceId] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const ov = await githubClient.getOverview();
      setOverview(ov);
      setGitName(ov.git_identity?.name || ov.viewer?.name || ov.viewer?.login || '');
      setGitEmail(ov.git_identity?.email || ov.viewer?.email || '');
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

  const handleSaveIdentity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gitName.trim() || !gitEmail.includes('@')) {
      onShowToast('Enter a valid Git name and email');
      return;
    }
    setSavingIdentity(true);
    try {
      await githubClient.setGitIdentity(gitName.trim(), gitEmail.trim());
      onShowToast('Saved global Git commit identity');
      await loadAll();
      onRefreshParent?.();
    } catch (err: any) {
      onShowToast(err?.message || 'Could not update Git identity');
    } finally {
      setSavingIdentity(false);
    }
  };

  const handleToggleWorkspaceBind = async (row: WorkspaceBindingRow) => {
    setBusyWorkspaceId(row.id);
    try {
      if (row.boundAccount) {
        await githubClient.bindWorkspaceAccount(row.id, null);
        onShowToast(`Unbound GitHub account from ${row.name}`);
      } else if (activeAccount) {
        await githubClient.bindWorkspaceAccount(row.id, { host: activeAccount.host, user: activeAccount.user });
        onShowToast(`Bound @${activeAccount.user} to ${row.name}`);
      }
      await loadWorkspaceBindings();
    } catch (err: any) {
      onShowToast(err?.message || 'Failed to update repository binding');
    } finally {
      setBusyWorkspaceId(null);
    }
  };

  const coreRate = overview?.rate_limit?.core;
  const ratePct = coreRate && coreRate.limit > 0 ? Math.round((coreRate.remaining / coreRate.limit) * 100) : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-fg-editor">Profile &amp; GitHub</h2>
          <p className="mt-1 text-xs text-fg-muted">
            Your GitHub CLI identity, global Git commit author, and workspace bindings.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-border-muted bg-surface-1 px-2.5 py-1.5 text-xs text-fg-muted hover:bg-surface-2 hover:text-fg-editor transition cursor-pointer"
        >
          <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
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
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={openGitHubAuth}
                  className="rounded-lg border border-border-muted bg-canvas px-3 py-1.5 text-xs font-medium text-fg-editor hover:bg-surface-2 transition cursor-pointer"
                >
                  Switch / Re-auth
                </button>
                {userProfile?.isAuthenticated && (
                  <button
                    type="button"
                    onClick={handleGitHubLogout}
                    className="rounded-lg border border-border-muted px-2.5 py-1.5 text-xs text-fg-muted hover:text-task-failed hover:border-task-failed/40 transition cursor-pointer"
                  >
                    Sign out
                  </button>
                )}
              </div>
            </div>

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
                {overview?.installed ? 'Sign in to GitHub' : 'GitHub CLI (gh) not detected'}
              </div>
              <p className="mt-1 text-xs text-fg-muted">
                {overview?.installed
                  ? 'Authenticate once with GitHub CLI to link PRs, Issues, and repository bindings.'
                  : 'Install GitHub CLI (brew install gh) to connect your GitHub account.'}
              </p>
            </div>
            <button
              type="button"
              onClick={openGitHubAuth}
              className="inline-flex items-center gap-1.5 rounded-lg bg-workbench-accent px-3.5 py-2 text-xs font-medium text-on-accent hover:opacity-90 transition cursor-pointer"
            >
              <KeyRound className="size-3.5" />
              Connect GitHub
            </button>
          </div>
        )}
      </div>

      {/* 2. Git Author Identity */}
      <form onSubmit={handleSaveIdentity} className="rounded-xl border border-border-muted bg-surface-1 p-4 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-xs font-semibold text-fg-editor">Git Commit Identity</h3>
            <p className="mt-0.5 text-[11px] text-fg-muted">
              Global <code className="font-mono">user.name</code> and <code className="font-mono">user.email</code> used for local commits.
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

      {/* 3. Workspace GitHub Bindings */}
      {workspaceRows.length > 0 && (
        <div className="space-y-2.5">
          <h3 className="text-xs font-semibold text-fg-editor">Repository Bindings</h3>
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
    </div>
  );
};
