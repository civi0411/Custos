import React, { useCallback, useEffect, useState } from 'react';
import { Download, ExternalLink, FolderGit2, Globe, Loader2, Lock, RefreshCw, Search, Star } from 'lucide-react';
import { githubClient } from '@/api/github_client';
import type { GitHubRepoItem } from '@/types/domain/github';

interface GitHubReposBrowserProps {
  defaultCloneDir?: string;
  onCloned?: (result: { repo: string; path: string; workspace?: any }) => void;
  onShowToast?: (msg: string) => void;
  compact?: boolean;
}

export const GitHubReposBrowser: React.FC<GitHubReposBrowserProps> = ({
  defaultCloneDir = '~/Projects',
  onCloned,
  onShowToast,
  compact = false,
}) => {
  const [repos, setRepos] = useState<GitHubRepoItem[]>([]);
  const [query, setQuery] = useState('');
  const [cloneDir, setCloneDir] = useState(defaultCloneDir);
  const [loading, setLoading] = useState(true);
  const [cloningRepo, setCloningRepo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setCloneDir(defaultCloneDir);
  }, [defaultCloneDir]);

  const loadRepos = useCallback(async (search = '') => {
    setLoading(true);
    setError(null);
    try {
      const res = await githubClient.listRepos(search, 30);
      setRepos(res.repos ?? []);
    } catch (err: any) {
      setError(err?.message || 'Could not load GitHub repositories.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRepos();
  }, [loadRepos]);

  const filtered = repos.filter((r) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      r.nameWithOwner.toLowerCase().includes(q) ||
      (r.description || '').toLowerCase().includes(q)
    );
  });

  const handleClone = async (repo: GitHubRepoItem) => {
    setCloningRepo(repo.nameWithOwner);
    setError(null);
    try {
      const res = await githubClient.cloneRepo({
        repo: repo.nameWithOwner,
        targetDir: cloneDir.trim() || '~/Projects',
        registerWorkspace: true,
      });
      onShowToast?.(`Cloned ${repo.nameWithOwner} to ${res.path}`);
      onCloned?.(res);
    } catch (err: any) {
      const msg = err?.message || 'Clone failed';
      setError(msg);
      onShowToast?.(msg);
    } finally {
      setCloningRepo(null);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-fg-subtle" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter your GitHub repositories..."
            className="w-full rounded-lg border border-border-muted bg-canvas pl-8 pr-3 py-1.5 text-xs text-fg-editor placeholder:text-fg-subtle focus:border-[var(--color-border-focus)] focus:outline-none"
          />
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] text-fg-muted shrink-0">Clone to:</span>
          <input
            type="text"
            value={cloneDir}
            onChange={(e) => setCloneDir(e.target.value)}
            aria-label="Clone destination folder"
            className="w-36 rounded-lg border border-border-muted bg-canvas px-2.5 py-1.5 font-mono text-[11px] text-fg-editor focus:border-[var(--color-border-focus)] focus:outline-none"
          />
        </div>
        <button
          type="button"
          onClick={() => void loadRepos()}
          disabled={loading}
          className="inline-flex items-center gap-1 rounded-lg border border-border-muted bg-surface-1 px-2.5 py-1.5 text-xs text-fg-muted hover:bg-surface-2 hover:text-fg-editor transition cursor-pointer disabled:opacity-50"
          title="Refresh repositories"
        >
          <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-task-failed/30 bg-task-failed/10 px-3 py-2 text-xs text-task-failed">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-8 text-xs text-fg-muted">
          <Loader2 className="size-4 animate-spin" />
          Loading GitHub repositories…
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border-muted bg-surface-1/50 px-4 py-6 text-center text-xs text-fg-muted">
          {query.trim() ? 'No repositories match that filter.' : 'No GitHub repositories returned for this account.'}
        </div>
      ) : (
        <div className={`divide-y divide-border-subtle rounded-xl border border-border-muted bg-surface-1 overflow-y-auto ${compact ? 'max-h-64' : 'max-h-80'}`}>
          {filtered.map((repo) => {
            const isCloning = cloningRepo === repo.nameWithOwner;
            return (
              <div
                key={repo.nameWithOwner}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-surface-2/50 transition"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <FolderGit2 className="size-3.5 shrink-0 text-fg-muted" />
                    <span className="truncate text-xs font-semibold text-fg-editor">{repo.nameWithOwner}</span>
                    <span className="inline-flex items-center gap-1 rounded-full border border-border-subtle bg-surface-2 px-1.5 py-0.5 text-[10px] text-fg-muted">
                      {repo.isPrivate ? <Lock className="size-2.5" /> : <Globe className="size-2.5" />}
                      {repo.isPrivate ? 'Private' : 'Public'}
                    </span>
                    {repo.primaryLanguage?.name && (
                      <span className="text-[10px] text-fg-subtle">{repo.primaryLanguage.name}</span>
                    )}
                    {typeof repo.stargazerCount === 'number' && repo.stargazerCount > 0 && (
                      <span className="inline-flex items-center gap-0.5 text-[10px] text-fg-subtle">
                        <Star className="size-2.5" />
                        {repo.stargazerCount}
                      </span>
                    )}
                  </div>
                  {repo.description && (
                    <p className="mt-0.5 truncate text-[11px] text-fg-muted">{repo.description}</p>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <a
                    href={repo.url}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-md p-1.5 text-fg-muted hover:bg-surface-2 hover:text-fg-editor transition"
                    title="Open on GitHub"
                  >
                    <ExternalLink className="size-3.5" />
                  </a>
                  <button
                    type="button"
                    disabled={!!cloningRepo}
                    onClick={() => void handleClone(repo)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-workbench-accent px-2.5 py-1.5 text-[11px] font-medium text-on-accent hover:opacity-90 transition cursor-pointer disabled:opacity-50"
                  >
                    {isCloning ? <Loader2 className="size-3 animate-spin" /> : <Download className="size-3" />}
                    {isCloning ? 'Cloning…' : 'Clone & Open'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
