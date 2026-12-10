import React, { useCallback, useEffect, useState } from 'react';
import type {
  MobileDiffFile,
  MobileGitHubIssue,
  MobileGitHubPr,
  MobileGitHubRun,
  WorkspaceSourceControlState,
} from '@mobile-core/index';
import { useMobileCore } from '../../providers/MobileCoreProvider';
import {
  BackIcon,
  CheckIcon,
  CloseIcon,
  GitBranchIcon,
  MinusIcon,
  PlusIcon,
} from '../../components/MobileIcons';
import { MobileGitHubTabPanel } from './MobileGitHubTabPanel';

export const MobileSourceControlDrawer: React.FC<{
  workspaceId: string;
  workspaceName: string;
  initialTab?: 'changes' | 'commits' | 'github';
  onClose: () => void;
  onAskAgentAboutDiff: (snippet: string) => void;
}> = ({ workspaceId, workspaceName, initialTab = 'changes', onClose, onAskAgentAboutDiff }) => {
  const { core, liveTick, showToast } = useMobileCore();
  const [sc, setSc] = useState<WorkspaceSourceControlState | null>(null);
  const [loadingSc, setLoadingSc] = useState(true);
  const [tab, setTab] = useState<'changes' | 'commits' | 'github'>(initialTab);
  const [commitMsg, setCommitMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [discardArmPath, setDiscardArmPath] = useState<string | null>(null);
  const [syncing, setSyncing] = useState<'fetch' | 'pull' | 'push' | null>(null);
  const [ghPrs, setGhPrs] = useState<MobileGitHubPr[]>([]);
  const [ghIssues, setGhIssues] = useState<MobileGitHubIssue[]>([]);
  const [ghRuns, setGhRuns] = useState<MobileGitHubRun[]>([]);
  const [ghRepo, setGhRepo] = useState('');
  const [loadingGh, setLoadingGh] = useState(false);
  const [ghError, setGhError] = useState<string | null>(null);

  const [reviewIdx, setReviewIdx] = useState<number | null>(null);
  const [diffText, setDiffText] = useState('');

  const loadGitHub = useCallback(async () => {
    setGhError(null);
    setLoadingGh(true);
    try {
      const [prRes, issRes, runRes] = await Promise.all([
        core.setupSettings.listWorkspacePrs(workspaceId),
        core.setupSettings.listWorkspaceIssues(workspaceId),
        core.setupSettings.listWorkspaceRuns(workspaceId, 8).catch(() => ({ repo: '', runs: [] })),
      ]);
      setGhRepo(prRes.repo || issRes.repo || runRes.repo);
      setGhPrs(prRes.prs);
      setGhIssues(issRes.issues);
      setGhRuns(runRes.runs);
    } catch (e) {
      setGhError(e instanceof Error ? e.message : 'GitHub remote unavailable');
    } finally {
      setLoadingGh(false);
    }
  }, [core.setupSettings, workspaceId]);

  const load = useCallback(async () => {
    try {
      const next = await core.sourceControl.loadSourceControl(workspaceId);
      setSc(next);
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e));
    } finally {
      setLoadingSc(false);
    }
  }, [core.sourceControl, showToast, workspaceId]);

  useEffect(() => {
    void load();
  }, [load, liveTick]);

  useEffect(() => {
    if (initialTab === 'github') void loadGitHub();
  }, [initialTab, loadGitHub]);

  const handleRemoteSync = async (action: 'fetch' | 'pull' | 'push') => {
    setSyncing(action);
    try {
      if (action === 'fetch') await core.sourceControl.fetchRemote(workspaceId);
      if (action === 'pull') await core.sourceControl.pullRemote(workspaceId);
      if (action === 'push') await core.sourceControl.pushRemote(workspaceId);
      showToast(action === 'fetch' ? 'Fetched origin' : action === 'pull' ? 'Pulled latest' : 'Pushed branch');
      await load();
    } catch (e) {
      showToast(e instanceof Error ? e.message : `Git ${action} failed`);
    } finally {
      setSyncing(null);
    }
  };

  const allFiles: MobileDiffFile[] = sc ? [...sc.staged, ...sc.unstaged] : [];
  const reviewedFile = reviewIdx !== null ? allFiles[reviewIdx] ?? null : null;

  const openFileReview = async (idx: number) => {
    const target = allFiles[idx];
    if (!target) return;
    setDiscardArmPath(null);
    setReviewIdx(idx);
    setDiffText('Loading diff…');
    try {
      const raw = target.hunks || (await core.sourceControl.loadFileDiff(workspaceId, target.path, target.isStaged));
      setDiffText(raw);
    } catch (e) {
      setDiffText(e instanceof Error ? e.message : String(e));
    }
  };

  const handleStageToggle = async (file: MobileDiffFile) => {
    setBusy(true);
    try {
      if (file.isStaged) await core.sourceControl.unstageFile(workspaceId, file.path);
      else await core.sourceControl.stageFile(workspaceId, file.path);
      await load();
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleDiscardTap = async (path: string, closeReviewOnDiscard = false) => {
    if (discardArmPath !== path) {
      setDiscardArmPath(path);
      return;
    }
    setBusy(true);
    setDiscardArmPath(null);
    try {
      await core.sourceControl.discardFile(workspaceId, path);
      showToast(`Discarded ${path.split('/').pop()}`);
      if (closeReviewOnDiscard) setReviewIdx(null);
      await load();
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleCommit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commitMsg.trim() || !sc || sc.staged.length === 0) return;
    setBusy(true);
    try {
      await core.sourceControl.commit(workspaceId, commitMsg);
      setCommitMsg('');
      showToast('Changes committed');
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  // Interactive Diff Reviewer Screen
  if (reviewedFile && reviewIdx !== null) {
    const lines = diffText.split('\n');
    return (
      <div className="mob-sheet-backdrop" onClick={onClose}>
        <div
          className="mob-sheet"
          style={{ height: '92dvh', maxHeight: '92dvh', display: 'flex', flexDirection: 'column', gap: 10 }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="mob-grabber" />
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <button type="button" onClick={() => setReviewIdx(null)} className="mob-icon-btn">
              <BackIcon size={20} />
            </button>
            <div style={{ minWidth: 0, flex: 1, textAlign: 'center' }}>
              <div className="mob-mono" style={{ fontSize: 13, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {reviewedFile.path.split('/').pop()}
              </div>
              <div style={{ fontSize: 11, color: 'var(--fg-muted)' }}>
                {reviewIdx + 1} of {allFiles.length} ·{' '}
                <span style={{ color: 'var(--task-done)' }}>+{reviewedFile.additions}</span>{' '}
                <span style={{ color: 'var(--task-failed)' }}>-{reviewedFile.deletions}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                const quote = `Review changes in \`${reviewedFile.path}\`:\n\`\`\`diff\n${lines.slice(0, 28).join('\n')}\n\`\`\``;
                onAskAgentAboutDiff(quote);
                onClose();
              }}
              className="mob-btn mob-btn-primary"
              style={{ minHeight: 38, fontSize: 12, padding: '0 11px' }}
            >
              Ask Agent
            </button>
          </div>

          <div
            className="mob-mono"
            style={{
              flex: 1,
              minHeight: 0,
              overflow: 'auto',
              borderRadius: 11,
              border: '1px solid var(--border-default)',
              background: 'var(--surface-0)',
              padding: '6px 0',
            }}
          >
            {lines.map((ln, idx) => {
              const kind = ln.startsWith('@@')
                ? 'hunk'
                : ln.startsWith('+') && !ln.startsWith('+++')
                  ? 'add'
                  : ln.startsWith('-') && !ln.startsWith('---')
                    ? 'del'
                    : 'ctx';
              return (
                <div key={idx} className="mob-diff-line" data-kind={kind}>
                  <span style={{ width: 32, flexShrink: 0, color: 'var(--fg-muted)', userSelect: 'none', textAlign: 'right', paddingRight: 8 }}>
                    {idx + 1}
                  </span>
                  <span style={{ whiteSpace: 'pre' }}>{ln}</span>
                </div>
              );
            })}
          </div>

          <div style={{ display: 'flex', gap: 7 }}>
            <button type="button" disabled={reviewIdx <= 0} onClick={() => void openFileReview(reviewIdx - 1)} className="mob-btn">
              Prev
            </button>
            {!reviewedFile.isStaged && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDiscardTap(reviewedFile.path, true)}
                className="mob-btn mob-btn-danger"
                style={{ fontSize: 12 }}
              >
                {discardArmPath === reviewedFile.path ? 'Confirm?' : 'Discard'}
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                await handleStageToggle(reviewedFile);
                if (reviewIdx + 1 < allFiles.length) void openFileReview(reviewIdx + 1);
                else setReviewIdx(null);
              }}
              className="mob-btn mob-btn-primary"
              style={{ flex: 1 }}
            >
              {reviewedFile.isStaged ? 'Unstage' : '+ Stage'}
              {reviewIdx + 1 < allFiles.length ? ' · Next' : ''}
            </button>
            <button type="button" disabled={reviewIdx + 1 >= allFiles.length} onClick={() => void openFileReview(reviewIdx + 1)} className="mob-btn">
              Next
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mob-sheet-backdrop" onClick={onClose}>
      <div
        className="mob-sheet"
        style={{ height: '90dvh', maxHeight: '90dvh', display: 'flex', flexDirection: 'column', gap: 12 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mob-grabber" />
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <div style={{ fontSize: 16, fontWeight: 700 }}>Source Control &amp; GitHub</div>
            <div style={{ fontSize: 12, color: 'var(--fg-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <GitBranchIcon size={13} color="var(--accent)" />
              <span className="mob-mono">{sc?.branch || workspaceName}</span>
              {sc?.tracking && <span>· {sc.tracking}</span>}
            </div>
          </div>
          <button type="button" aria-label="Close source control" onClick={onClose} className="mob-icon-btn">
            <CloseIcon size={18} />
          </button>
        </div>

        {/* Remote Git Sync Bar */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
          {(['fetch', 'pull', 'push'] as const).map((op) => (
            <button
              key={op}
              type="button"
              disabled={syncing !== null}
              onClick={() => void handleRemoteSync(op)}
              className="mob-btn"
              style={{ minHeight: 36, fontSize: 12 }}
            >
              {syncing === op ? `${op}…` : op[0].toUpperCase() + op.slice(1)}
            </button>
          ))}
        </div>

        {/* Segmented [Changes | Commits | GitHub] */}
        <div className="mob-segmented">
          <button type="button" data-active={tab === 'changes'} onClick={() => setTab('changes')} className="mob-seg-btn">
            {allFiles.length > 0 ? `Changes (${allFiles.length})` : 'Changes'}
          </button>
          <button type="button" data-active={tab === 'commits'} onClick={() => setTab('commits')} className="mob-seg-btn">
            {(sc?.commits.length ?? 0) > 0 ? `Commits (${sc?.commits.length})` : 'Commits'}
          </button>
          <button
            type="button"
            data-active={tab === 'github'}
            onClick={() => {
              setTab('github');
              void loadGitHub();
            }}
            className="mob-seg-btn"
          >
            GitHub
          </button>
        </div>

        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
          {tab === 'github' ? (
            <MobileGitHubTabPanel
              repo={ghRepo}
              branch={sc?.branch}
              prs={ghPrs}
              issues={ghIssues}
              runs={ghRuns}
              loading={loadingGh}
              error={ghError}
              onCreatePr={async (input) => {
                try {
                  const res = await core.setupSettings.createWorkspacePr(workspaceId, input);
                  showToast(res.number ? `Created PR #${res.number}` : 'Pull request created');
                  await loadGitHub();
                } catch (e) {
                  showToast(e instanceof Error ? e.message : 'Failed to create pull request');
                  throw e;
                }
              }}
              onAskAgent={(snippet) => {
                onAskAgentAboutDiff(snippet);
                onClose();
              }}
            />
          ) : tab === 'commits' ? (
            <div className="mob-group">
              {(sc?.commits ?? []).map((c) => (
                <div key={c.oid} className="mob-row-static" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 3 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 600 }}>{c.subject}</div>
                  <div className="mob-mono" style={{ fontSize: 11, color: 'var(--fg-muted)' }}>
                    {c.oid} · {c.author}
                  </div>
                </div>
              ))}
            </div>
          ) : loadingSc && !sc ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="mob-skeleton" style={{ height: 48 }} />
              <div className="mob-skeleton" style={{ height: 48 }} />
            </div>
          ) : sc?.isClean ? (
            <div className="mob-card" style={{ textAlign: 'center', padding: 26, color: 'var(--fg-muted)', fontSize: 13.5 }}>
              Working tree is clean.
            </div>
          ) : (
            <>
              {/* Staged Section */}
              {sc && sc.staged.length > 0 && (
                <section>
                  <div className="mob-section-head">
                    <span className="mob-section-label" style={{ color: 'var(--task-done)' }}>
                      Staged ({sc.staged.length})
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          await core.sourceControl.unstageAll(workspaceId, sc.staged.map((f) => f.path));
                          await load();
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="mob-pill"
                      style={{ minHeight: 30, fontSize: 11 }}
                    >
                      Unstage all
                    </button>
                  </div>
                  <div className="mob-group">
                    {sc.staged.map((f, i) => (
                      <div key={f.path} className="mob-row-static">
                        <button
                          type="button"
                          onClick={() => void openFileReview(i)}
                          style={{ flex: 1, minWidth: 0, textAlign: 'left', border: 0, background: 'transparent', padding: 0, cursor: 'pointer' }}
                        >
                          <div className="mob-mono" style={{ fontSize: 12.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {f.path}
                          </div>
                          <div className="mob-mono" style={{ fontSize: 11, marginTop: 2 }}>
                            <span style={{ color: 'var(--task-done)' }}>+{f.additions}</span>{' '}
                            <span style={{ color: 'var(--task-failed)' }}>-{f.deletions}</span>
                          </div>
                        </button>
                        <button
                          type="button"
                          aria-label={`Unstage ${f.path}`}
                          disabled={busy}
                          onClick={() => void handleStageToggle(f)}
                          className="mob-btn"
                          style={{ minHeight: 38, width: 38, padding: 0 }}
                        >
                          <MinusIcon size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Unstaged Section */}
              {sc && sc.unstaged.length > 0 && (
                <section>
                  <div className="mob-section-head">
                    <span className="mob-section-label" style={{ color: 'var(--task-blocked)' }}>
                      Unstaged ({sc.unstaged.length})
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          await core.sourceControl.stageAll(workspaceId, sc.unstaged.map((f) => f.path));
                          await load();
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="mob-pill"
                      style={{ minHeight: 30, fontSize: 11 }}
                    >
                      Stage all
                    </button>
                  </div>
                  <div className="mob-group">
                    {sc.unstaged.map((f, i) => (
                      <div key={f.path} className="mob-row-static">
                        <button
                          type="button"
                          onClick={() => void openFileReview((sc.staged.length || 0) + i)}
                          style={{ flex: 1, minWidth: 0, textAlign: 'left', border: 0, background: 'transparent', padding: 0, cursor: 'pointer' }}
                        >
                          <div className="mob-mono" style={{ fontSize: 12.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {f.path}
                          </div>
                          <div className="mob-mono" style={{ fontSize: 11, marginTop: 2 }}>
                            <span style={{ color: 'var(--task-done)' }}>+{f.additions}</span>{' '}
                            <span style={{ color: 'var(--task-failed)' }}>-{f.deletions}</span>
                          </div>
                        </button>
                        <button
                          type="button"
                          aria-label={`Discard ${f.path}`}
                          disabled={busy}
                          onClick={() => void handleDiscardTap(f.path)}
                          className="mob-btn mob-btn-danger"
                          style={{ minHeight: 38, padding: '0 9px', fontSize: 11 }}
                        >
                          {discardArmPath === f.path ? 'Confirm?' : 'Discard'}
                        </button>
                        <button
                          type="button"
                          aria-label={`Stage ${f.path}`}
                          disabled={busy}
                          onClick={() => void handleStageToggle(f)}
                          className="mob-btn mob-btn-primary"
                          style={{ minHeight: 38, width: 38, padding: 0 }}
                        >
                          <PlusIcon size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>

        {/* Next-Step Commit Bar */}
        {tab === 'changes' && sc && !sc.isClean && (
          <form onSubmit={handleCommit} style={{ display: 'flex', flexDirection: 'column', gap: 8, borderTop: '1px solid var(--border-subtle)', paddingTop: 10 }}>
            {sc.staged.length > 0 ? (
              <>
                <input
                  type="text"
                  className="mob-input"
                  placeholder="Commit message…"
                  value={commitMsg}
                  onChange={(e) => setCommitMsg(e.target.value)}
                  style={{ fontSize: 16 }}
                />
                <button
                  type="submit"
                  disabled={busy || !commitMsg.trim()}
                  className="mob-btn mob-btn-primary"
                  style={{ width: '100%', minHeight: 42 }}
                >
                  <CheckIcon size={16} />
                  <span>Commit {sc.staged.length} Staged File{sc.staged.length === 1 ? '' : 's'}</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await core.sourceControl.stageAll(workspaceId, sc.unstaged.map((f) => f.path));
                    await load();
                  } finally {
                    setBusy(false);
                  }
                }}
                className="mob-btn mob-btn-primary"
                style={{ width: '100%', minHeight: 42 }}
              >
                <PlusIcon size={16} />
                <span>Stage All ({sc.unstaged.length})</span>
              </button>
            )}
          </form>
        )}
      </div>
    </div>
  );
};
