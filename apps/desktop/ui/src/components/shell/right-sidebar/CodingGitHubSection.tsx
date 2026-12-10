import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  CheckCircle2,
  CircleDot,
  Clock,
  ExternalLink,
  GitBranch,
  GitPullRequest,
  Loader2,
  Plus,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import { githubClient } from '@/api/github_client';
import { useAppContext } from '@/context/AppContext';
import type { ExecutionWorkspace } from '@/types/domain';
import type { GitHubIssueItem, GitHubPrItem, GitHubRunItem } from '@/types/domain/github';

export const CodingGitSyncBar: React.FC<{
  workspace?: ExecutionWorkspace | null;
  onSynced?: () => void;
}> = ({ workspace, onSynced }) => {
  const { showToast } = useAppContext();
  const [busyAction, setBusyAction] = useState<'fetch' | 'pull' | 'push' | null>(null);

  if (!workspace || workspace.kind?.type !== 'git') return null;

  const runSync = async (action: 'fetch' | 'pull' | 'push') => {
    setBusyAction(action);
    try {
      if (action === 'fetch') await githubClient.fetchRemote(workspace.id);
      if (action === 'pull') await githubClient.pullRemote(workspace.id);
      if (action === 'push') await githubClient.pushRemote(workspace.id);
      showToast(
        action === 'fetch'
          ? 'Fetched remote refs'
          : action === 'pull'
            ? 'Pulled latest commits'
            : 'Pushed branch to remote'
      );
      onSynced?.();
    } catch (err: any) {
      showToast(err?.message || `Git ${action} failed`);
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="flex items-center gap-1 rounded-lg border border-border-subtle bg-surface-1 p-1">
      {([
        { id: 'fetch', label: 'Fetch', icon: RefreshCw },
        { id: 'pull', label: 'Pull', icon: ArrowDownToLine },
        { id: 'push', label: 'Push', icon: ArrowUpFromLine },
      ] as const).map(({ id, label, icon: Icon }) => {
        const busy = busyAction === id;
        return (
          <button
            key={id}
            type="button"
            disabled={busyAction !== null}
            onClick={() => void runSync(id)}
            className="flex flex-1 items-center justify-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-fg-muted hover:bg-surface-2 hover:text-fg-editor transition cursor-pointer disabled:opacity-50"
          >
            <Icon className={`size-3 ${busy ? 'animate-spin' : ''}`} />
            {label}
          </button>
        );
      })}
    </div>
  );
};

export const CodingGitHubSection: React.FC<{
  workspace?: ExecutionWorkspace | null;
  initialBorder?: boolean;
}> = ({ workspace, initialBorder = true }) => {
  const { openAccount, showToast } = useAppContext();
  const [subTab, setSubTab] = useState<'prs' | 'issues' | 'runs'>('prs');
  const [repoName, setRepoName] = useState<string | null>(null);
  const [prs, setPrs] = useState<GitHubPrItem[]>([]);
  const [issues, setIssues] = useState<GitHubIssueItem[]>([]);
  const [runs, setRuns] = useState<GitHubRunItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [creatingPr, setCreatingPr] = useState(false);
  const [prTitle, setPrTitle] = useState('');
  const [prBody, setPrBody] = useState('');
  const [prDraft, setPrDraft] = useState(false);
  const [submittingPr, setSubmittingPr] = useState(false);

  const loadGitHubData = useCallback(async () => {
    if (!workspace || workspace.kind?.type !== 'git') {
      setRepoName(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [prRes, issueRes, runRes] = await Promise.all([
        githubClient.listPrs(workspace.id, 'open'),
        githubClient.listIssues(workspace.id, 'open'),
        githubClient.listRuns(workspace.id, 6),
      ]);
      setRepoName(prRes.repo || issueRes.repo || runRes.repo || null);
      setPrs(prRes.prs ?? []);
      setIssues(issueRes.issues ?? []);
      setRuns(runRes.runs ?? []);
    } catch (err: any) {
      setError(err?.message || 'GitHub remote not available for this workspace');
    } finally {
      setLoading(false);
    }
  }, [workspace]);

  useEffect(() => {
    void loadGitHubData();
  }, [loadGitHubData]);

  const handleCreatePr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspace || !prTitle.trim()) return;
    setSubmittingPr(true);
    try {
      const res = await githubClient.createPr(workspace.id, {
        title: prTitle.trim(),
        body: prBody.trim(),
        draft: prDraft,
      });
      showToast(`Created Pull Request${res.url ? `: ${res.url}` : ''}`);
      setPrTitle('');
      setPrBody('');
      setCreatingPr(false);
      await loadGitHubData();
    } catch (err: any) {
      showToast(err?.message || 'Failed to create Pull Request');
    } finally {
      setSubmittingPr(false);
    }
  };

  if (!workspace || workspace.kind?.type !== 'git') return null;

  return (
    <div className={initialBorder ? 'space-y-2.5 border-t border-border-subtle pt-3' : 'space-y-2.5'}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <GitBranch className="size-3.5 shrink-0 text-fg-muted" />
          <span className="truncate text-[11px] font-semibold text-fg-editor">
            {repoName || 'GitHub'}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {repoName && (
            <button
              type="button"
              onClick={() => setCreatingPr((v) => !v)}
              className="inline-flex items-center gap-0.5 rounded-md border border-border-subtle bg-surface-1 px-1.5 py-0.5 text-[10px] font-medium text-fg-editor hover:bg-surface-2 cursor-pointer"
              title="Create Pull Request from current branch"
            >
              <Plus className="size-2.5" />
              PR
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadGitHubData()}
            disabled={loading}
            className="rounded p-1 text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
            title="Refresh GitHub"
          >
            <RefreshCw className={`size-3 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error ? (
        <div className="rounded-lg border border-border-subtle bg-surface-1 p-2.5 text-[11px] text-fg-muted space-y-1.5">
          <p className="leading-4">{error}</p>
          <button
            type="button"
            onClick={() => openAccount('profile')}
            className="text-[11px] font-medium text-fg-editor underline underline-offset-2 cursor-pointer"
          >
            Open Account &amp; GitHub →
          </button>
        </div>
      ) : (
        <>
          {creatingPr && (
            <form
              onSubmit={handleCreatePr}
              className="rounded-lg border border-border-muted bg-surface-1 p-2.5 space-y-2"
            >
              <input
                type="text"
                value={prTitle}
                onChange={(e) => setPrTitle(e.target.value)}
                placeholder="Pull request title…"
                required
                className="w-full rounded border border-border-muted bg-canvas px-2 py-1 text-[11px] text-fg-editor focus:border-[var(--color-border-focus)] focus:outline-none"
              />
              <textarea
                rows={2}
                value={prBody}
                onChange={(e) => setPrBody(e.target.value)}
                placeholder="Summary (optional)…"
                className="w-full rounded border border-border-muted bg-canvas px-2 py-1 text-[11px] text-fg-editor focus:border-[var(--color-border-focus)] focus:outline-none resize-none"
              />
              <div className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-1.5 text-[10.5px] text-fg-muted cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prDraft}
                    onChange={(e) => setPrDraft(e.target.checked)}
                    className="accent-[var(--color-workbench-accent)]"
                  />
                  Draft PR
                </label>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setCreatingPr(false)}
                    className="rounded px-2 py-0.5 text-[10.5px] text-fg-muted hover:bg-surface-2 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submittingPr || !prTitle.trim()}
                    className="rounded bg-workbench-accent px-2 py-0.5 text-[10.5px] font-medium text-on-accent disabled:opacity-50 cursor-pointer"
                  >
                    {submittingPr ? 'Creating…' : 'Create'}
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Sub-tabs */}
          <div className="flex items-center gap-1 rounded-lg bg-surface-1 p-0.5 text-[10.5px]">
            {([
              { id: 'prs', label: `PRs (${prs.length})` },
              { id: 'issues', label: `Issues (${issues.length})` },
              { id: 'runs', label: `CI (${runs.length})` },
            ] as const).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`flex-1 rounded-md py-1 font-medium transition cursor-pointer ${
                  subTab === t.id
                    ? 'bg-surface-2 text-fg-editor shadow-xs'
                    : 'text-fg-muted hover:text-fg-editor'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {loading && prs.length === 0 && issues.length === 0 && runs.length === 0 ? (
            <div className="flex items-center justify-center gap-1.5 py-4 text-[11px] text-fg-muted">
              <Loader2 className="size-3.5 animate-spin" />
              Loading GitHub…
            </div>
          ) : subTab === 'prs' ? (
            prs.length === 0 ? (
              <p className="py-2 text-[11px] text-fg-muted">No open pull requests.</p>
            ) : (
              <div className="space-y-1">
                {prs.slice(0, 8).map((pr) => (
                  <a
                    key={pr.number}
                    href={pr.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-start gap-2 rounded-lg px-2 py-1.5 hover:bg-surface-2 transition"
                  >
                    <GitPullRequest
                      className={`mt-0.5 size-3.5 shrink-0 ${
                        pr.isDraft ? 'text-fg-subtle' : 'text-task-active'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[11.5px] font-medium text-fg-editor">
                        #{pr.number} {pr.title}
                      </div>
                      <div className="truncate font-mono text-[10px] text-fg-subtle">
                        {pr.headRefName} → {pr.baseRefName}
                        {pr.isDraft ? ' · draft' : ''}
                      </div>
                    </div>
                    <ExternalLink className="mt-0.5 size-3 shrink-0 text-fg-subtle" />
                  </a>
                ))}
              </div>
            )
          ) : subTab === 'issues' ? (
            issues.length === 0 ? (
              <p className="py-2 text-[11px] text-fg-muted">No open issues.</p>
            ) : (
              <div className="space-y-1">
                {issues.slice(0, 8).map((issue) => (
                  <a
                    key={issue.number}
                    href={issue.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-start gap-2 rounded-lg px-2 py-1.5 hover:bg-surface-2 transition"
                  >
                    <CircleDot className="mt-0.5 size-3.5 shrink-0 text-task-active" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[11.5px] font-medium text-fg-editor">
                        #{issue.number} {issue.title}
                      </div>
                      {issue.labels && issue.labels.length > 0 && (
                        <div className="mt-0.5 flex flex-wrap gap-1">
                          {issue.labels.slice(0, 3).map((l) => (
                            <span
                              key={l.name}
                              className="rounded bg-surface-2 px-1 py-0.5 text-[9.5px] text-fg-muted"
                            >
                              {l.name}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                    <ExternalLink className="mt-0.5 size-3 shrink-0 text-fg-subtle" />
                  </a>
                ))}
              </div>
            )
          ) : runs.length === 0 ? (
            <p className="py-2 text-[11px] text-fg-muted">No recent workflow runs.</p>
          ) : (
            <div className="space-y-1">
              {runs.map((run) => {
                const ok = run.conclusion === 'success';
                const fail = run.conclusion === 'failure';
                return (
                  <a
                    key={run.databaseId}
                    href={run.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-surface-2 transition"
                  >
                    {ok ? (
                      <CheckCircle2 className="size-3.5 shrink-0 text-task-active" />
                    ) : fail ? (
                      <XCircle className="size-3.5 shrink-0 text-task-failed" />
                    ) : (
                      <Clock className="size-3.5 shrink-0 text-task-blocked" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[11px] font-medium text-fg-editor">
                        {run.displayTitle || run.workflowName}
                      </div>
                      <div className="truncate font-mono text-[10px] text-fg-subtle">
                        {run.headBranch} · {run.conclusion || run.status}
                      </div>
                    </div>
                  </a>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
};
