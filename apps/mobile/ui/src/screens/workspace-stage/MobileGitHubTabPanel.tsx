import React, { useState } from 'react';
import type {
  MobileGitHubIssue,
  MobileGitHubPr,
  MobileGitHubRun,
} from '@mobile-core/index';
import {
  ExternalLinkIcon,
  GitHubIcon,
  GitPullRequestIcon,
  PlusIcon,
} from '../../components/MobileIcons';

function runStatusColor(run: MobileGitHubRun): string {
  const c = (run.conclusion || '').toLowerCase();
  const s = (run.status || '').toLowerCase();
  if (c === 'success') return 'var(--task-done)';
  if (c === 'failure' || c === 'timed_out' || c === 'cancelled') return 'var(--task-failed)';
  if (s === 'in_progress' || s === 'queued' || s === 'pending') return 'var(--task-blocked)';
  return 'var(--fg-muted)';
}

function runStatusLabel(run: MobileGitHubRun): string {
  if (run.conclusion) return run.conclusion.replace(/_/g, ' ');
  return (run.status || 'unknown').replace(/_/g, ' ');
}

export const MobileGitHubTabPanel: React.FC<{
  repo: string;
  branch?: string;
  prs: MobileGitHubPr[];
  issues: MobileGitHubIssue[];
  runs: MobileGitHubRun[];
  loading: boolean;
  error: string | null;
  onCreatePr: (input: {
    title: string;
    body?: string;
    base?: string;
    draft?: boolean;
  }) => Promise<void>;
  onAskAgent: (snippet: string) => void;
}> = ({
  repo,
  branch,
  prs,
  issues,
  runs,
  loading,
  error,
  onCreatePr,
  onAskAgent,
}) => {
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState('');
  const [base, setBase] = useState('');
  const [body, setBody] = useState('');
  const [draft, setDraft] = useState(false);
  const [creating, setCreating] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setCreating(true);
    try {
      await onCreatePr({ title: title.trim(), body: body.trim(), base: base.trim() || undefined, draft });
      setTitle('');
      setBody('');
      setBase('');
      setDraft(false);
      setShowCreate(false);
    } finally {
      setCreating(false);
    }
  };

  if (loading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="mob-skeleton" style={{ height: 54 }} />
        <div className="mob-skeleton" style={{ height: 84 }} />
        <div className="mob-skeleton" style={{ height: 84 }} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="mob-card" style={{ fontSize: 12.5, color: 'var(--fg-muted)', lineHeight: 1.5 }}>
        {error}
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Repo Banner + Create PR Trigger */}
      <div className="mob-group">
        <div className="mob-row-static" style={{ justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0, flex: 1 }}>
            <GitHubIcon size={17} color="var(--fg-editor)" />
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="mob-mono" style={{ fontSize: 12.5, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {repo || 'Linked GitHub Remote'}
              </div>
              {branch && (
                <div className="mob-mono" style={{ fontSize: 11, color: 'var(--fg-muted)' }}>
                  Branch: {branch}
                </div>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="mob-btn mob-btn-primary"
            style={{ minHeight: 34, padding: '0 10px', fontSize: 12 }}
          >
            <PlusIcon size={13} />
            <span>{showCreate ? 'Close' : 'New PR'}</span>
          </button>
        </div>

        {showCreate && (
          <form onSubmit={handleSubmit} className="mob-row-static" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
            <input
              type="text"
              className="mob-input"
              placeholder="Pull request title…"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              style={{ fontSize: 16 }}
            />
            <div style={{ display: 'flex', gap: 7, alignItems: 'center' }}>
              <input
                type="text"
                className="mob-input mob-mono"
                placeholder="Base branch (default: main)"
                value={base}
                onChange={(e) => setBase(e.target.value)}
                autoCapitalize="none"
                autoCorrect="off"
                style={{ flex: 1, fontSize: 14 }}
              />
              <button
                type="button"
                onClick={() => setDraft((v) => !v)}
                className="mob-pill"
                style={{
                  minHeight: 38,
                  color: draft ? 'var(--accent)' : 'var(--fg-muted)',
                  borderColor: draft ? 'var(--accent)' : 'var(--border-default)',
                  background: draft ? 'var(--accent-soft)' : 'transparent',
                }}
              >
                {draft ? 'Draft: On' : 'Draft'}
              </button>
            </div>
            <textarea
              rows={3}
              className="mob-input"
              placeholder="Summary of changes (optional)…"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              style={{ fontSize: 14, resize: 'none' }}
            />
            <button
              type="submit"
              disabled={creating || !title.trim()}
              className="mob-btn mob-btn-primary"
              style={{ width: '100%' }}
            >
              <GitPullRequestIcon size={15} />
              <span>{creating ? 'Creating Pull Request…' : 'Create Pull Request'}</span>
            </button>
          </form>
        )}
      </div>

      {/* Pull Requests */}
      <div>
        <div className="mob-section-head">
          <span className="mob-section-label">Pull Requests ({prs.length})</span>
        </div>
        {prs.length === 0 ? (
          <div className="mob-card" style={{ fontSize: 12.5, color: 'var(--fg-muted)' }}>
            No open pull requests on this repository.
          </div>
        ) : (
          <div className="mob-group">
            {prs.map((pr) => (
              <div key={pr.number} className="mob-row-static" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
                <div style={{ fontSize: 13.5, fontWeight: 650, lineHeight: 1.35 }}>
                  <span className="mob-mono" style={{ color: 'var(--accent)' }}>#{pr.number}</span> {pr.title}
                </div>
                <div className="mob-mono" style={{ fontSize: 11, color: 'var(--fg-muted)' }}>
                  {pr.headRefName} → {pr.baseRefName}{pr.isDraft ? ' · draft' : ''}
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <a
                    href={pr.url}
                    target="_blank"
                    rel="noreferrer"
                    className="mob-pill"
                    style={{ minHeight: 32, textDecoration: 'none', color: 'var(--fg-editor)', fontSize: 11.5 }}
                  >
                    <ExternalLinkIcon size={12} /> Open PR
                  </a>
                  <button
                    type="button"
                    onClick={() =>
                      onAskAgent(
                        `Review GitHub PR #${pr.number} (${pr.title}, branch ${pr.headRefName} -> ${pr.baseRefName}): ${pr.url}`,
                      )
                    }
                    className="mob-pill"
                    style={{ minHeight: 32, color: 'var(--accent)', borderColor: 'var(--accent)', fontSize: 11.5 }}
                  >
                    Ask Agent
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* CI Checks & Actions Runs */}
      <div>
        <div className="mob-section-head">
          <span className="mob-section-label">CI Checks &amp; Runs ({runs.length})</span>
        </div>
        {runs.length === 0 ? (
          <div className="mob-card" style={{ fontSize: 12.5, color: 'var(--fg-muted)' }}>
            No recent GitHub Actions runs found.
          </div>
        ) : (
          <div className="mob-group">
            {runs.map((run) => {
              const color = runStatusColor(run);
              const failed = (run.conclusion || '').toLowerCase() === 'failure';
              return (
                <div key={run.databaseId} className="mob-row-static" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 5 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <span style={{ fontSize: 13, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
                      {run.displayTitle || run.workflowName}
                    </span>
                    <span className="mob-chip" style={{ color, borderColor: color, textTransform: 'capitalize' }}>
                      {runStatusLabel(run)}
                    </span>
                  </div>
                  <div className="mob-mono" style={{ fontSize: 11, color: 'var(--fg-muted)' }}>
                    {run.workflowName}{run.headBranch ? ` · ${run.headBranch}` : ''}
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {run.url && (
                      <a
                        href={run.url}
                        target="_blank"
                        rel="noreferrer"
                        className="mob-pill"
                        style={{ minHeight: 30, textDecoration: 'none', color: 'var(--fg-editor)', fontSize: 11 }}
                      >
                        <ExternalLinkIcon size={11} /> Logs
                      </a>
                    )}
                    {failed && (
                      <button
                        type="button"
                        onClick={() =>
                          onAskAgent(
                            `Investigate and fix failing CI run "${run.workflowName}" (${run.displayTitle}) on branch ${run.headBranch || branch || 'current'}: ${run.url}`,
                          )
                        }
                        className="mob-pill"
                        style={{ minHeight: 30, color: 'var(--task-failed)', borderColor: 'var(--task-failed)', fontSize: 11 }}
                      >
                        Fix with Agent
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Open Issues */}
      <div>
        <div className="mob-section-head">
          <span className="mob-section-label">Open Issues ({issues.length})</span>
        </div>
        {issues.length === 0 ? (
          <div className="mob-card" style={{ fontSize: 12.5, color: 'var(--fg-muted)' }}>
            No open issues on this repository.
          </div>
        ) : (
          <div className="mob-group">
            {issues.map((iss) => (
              <div key={iss.number} className="mob-row-static" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
                <div style={{ fontSize: 13.5, fontWeight: 650, lineHeight: 1.35 }}>
                  <span className="mob-mono" style={{ color: 'var(--fg-muted)' }}>#{iss.number}</span> {iss.title}
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <a
                    href={iss.url}
                    target="_blank"
                    rel="noreferrer"
                    className="mob-pill"
                    style={{ minHeight: 32, textDecoration: 'none', color: 'var(--fg-editor)', fontSize: 11.5 }}
                  >
                    <ExternalLinkIcon size={12} /> Open Issue
                  </a>
                  <button
                    type="button"
                    onClick={() =>
                      onAskAgent(`Investigate and propose a fix for GitHub Issue #${iss.number} (${iss.title}): ${iss.url}`)
                    }
                    className="mob-pill"
                    style={{ minHeight: 32, color: 'var(--accent)', borderColor: 'var(--accent)', fontSize: 11.5 }}
                  >
                    Ask Agent
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
