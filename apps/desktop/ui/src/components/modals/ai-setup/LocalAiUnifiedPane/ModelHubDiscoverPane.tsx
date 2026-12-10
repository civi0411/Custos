import React, { useEffect, useState } from 'react';
import { Check, Download, Loader2, Search, Sparkles, X } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';

interface HfRepo {
  repo_id: string;
  downloads: number;
  likes: number;
  recommended_quant?: string | null;
}

interface HfFile {
  rfilename: string;
  size_bytes: number;
  quant?: string | null;
  is_mmproj: boolean;
  is_recommended: boolean;
}

interface HfJob {
  download_id: string;
  repo_id: string;
  file_name: string;
  bytes_downloaded: number;
  total_bytes?: number | null;
  status: 'queued' | 'downloading' | 'completed' | 'failed' | 'cancelled';
  error?: string | null;
}

const PRESETS = ['qwen3 gguf', 'deepseek gguf', 'gemma-3 gguf', 'llama-3 gguf'];

export const ModelHubDiscoverPane: React.FC<{ onCompleted?: () => void }> = ({ onCompleted }) => {
  const [query, setQuery] = useState('qwen3 gguf');
  const [searching, setSearching] = useState(false);
  const [repos, setRepos] = useState<HfRepo[]>([]);
  const [expandedRepo, setExpandedRepo] = useState<string | null>(null);
  const [repoFiles, setRepoFiles] = useState<HfFile[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [downloads, setDownloads] = useState<HfJob[]>([]);
  const [fitsOnly, setFitsOnly] = useState(false);
  const [memLimitBytes, setMemLimitBytes] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runSearch = async (q = query) => {
    setSearching(true);
    setError(null);
    try {
      const res = await daemonClient.searchHfGgufModels(q, 10);
      setRepos(res.models || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSearching(false);
    }
  };

  useEffect(() => {
    void runSearch('qwen3 gguf');
    void daemonClient.listHfDownloads().then((r) => setDownloads(r.downloads || [])).catch(() => {});
    void daemonClient
      .getLocalHardware()
      .then((hw) => setMemLimitBytes(hw.metal_vram_limit_bytes ?? hw.total_ram_bytes ?? null))
      .catch(() => {});
  }, []);

  const hasActive = downloads.some((d) => d.status === 'queued' || d.status === 'downloading');
  useEffect(() => {
    if (!hasActive) return;
    const id = window.setInterval(() => {
      if (document.hidden) return;
      daemonClient
        .listHfDownloads()
        .then((r) => {
          const next = (r.downloads || []) as HfJob[];
          setDownloads(next);
          if (next.some((d) => d.status === 'completed')) {
            onCompleted?.();
          }
        })
        .catch(() => {});
    }, 1000);
    return () => window.clearInterval(id);
  }, [hasActive, onCompleted]);

  const inspectRepo = async (repoId: string) => {
    if (expandedRepo === repoId) {
      setExpandedRepo(null);
      return;
    }
    setExpandedRepo(repoId);
    setLoadingFiles(true);
    setError(null);
    try {
      const res = await daemonClient.listHfRepoGgufFiles(repoId);
      setRepoFiles(res.files || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingFiles(false);
    }
  };

  const triggerDownload = async (repoId: string, fileName: string) => {
    const mmproj = repoFiles.find((f) => f.is_mmproj)?.rfilename;
    setError(null);
    try {
      const job = await daemonClient.startHfDownload(repoId, fileName, mmproj);
      setDownloads((prev) => [job, ...prev.filter((d) => d.download_id !== job.download_id)]);
      window.dispatchEvent(new CustomEvent('custos:hf-download-updated'));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="space-y-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="size-3.5 text-fg-subtle absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void runSearch()}
            placeholder="Search GGUF models (e.g. Qwen/Qwen3-8B-GGUF)…"
            className="w-full rounded-lg border border-border-default bg-surface-0 pl-8 pr-3 py-1.5 font-mono text-xs text-fg-editor outline-none"
          />
        </div>
        <button
          type="button"
          onClick={() => void runSearch()}
          disabled={searching}
          className="rounded-lg bg-fg-editor px-3 py-1.5 font-semibold text-canvas hover:opacity-90 disabled:opacity-50 cursor-pointer"
        >
          {searching ? 'Searching…' : 'Search HF'}
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {PRESETS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => {
                setQuery(p);
                void runSearch(p);
              }}
              className="rounded-full border border-border-subtle bg-surface-2 px-2.5 py-0.5 font-mono text-[10px] text-fg-muted hover:text-fg-editor cursor-pointer"
            >
              {p}
            </button>
          ))}
        </div>
        {memLimitBytes !== null && (
          <label className="inline-flex items-center gap-1.5 text-[10.5px] font-mono text-fg-muted cursor-pointer">
            <input
              type="checkbox"
              checked={fitsOnly}
              onChange={(e) => setFitsOnly(e.target.checked)}
              className="accent-fg-editor"
            />
            <span>Fits Memory ({(memLimitBytes / 1024 ** 3).toFixed(0)}G)</span>
          </label>
        )}
      </div>

      {downloads.length > 0 && (
        <div className="rounded-xl border border-border-default bg-surface-0 p-2.5 space-y-1.5">
          {downloads.slice(0, 3).map((dl) => {
            const pct = dl.total_bytes ? Math.min(100, Math.round((dl.bytes_downloaded / dl.total_bytes) * 100)) : null;
            return (
              <div key={dl.download_id} className="flex items-center justify-between gap-2 font-mono text-[10.5px]">
                <span className="truncate text-fg-editor">{dl.file_name}</span>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-fg-muted">
                    {dl.status === 'completed' ? 'Done' : pct !== null ? `${pct}%` : dl.status}
                  </span>
                  {(dl.status === 'downloading' || dl.status === 'queued') && (
                    <button
                      type="button"
                      onClick={() =>
                        void daemonClient
                          .cancelHfDownload(dl.download_id)
                          .then(() => window.dispatchEvent(new CustomEvent('custos:hf-download-updated')))
                      }
                      className="text-fg-subtle hover:text-task-failed cursor-pointer"
                    >
                      <X size={11} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-task-failed/30 bg-task-failed/10 px-3 py-2 text-[11px] font-mono text-task-failed">
          {error}
        </div>
      )}

      <div className="space-y-1.5 max-h-80 overflow-y-auto pr-0.5">
        {repos.map((repo) => (
          <div key={repo.repo_id} className="rounded-xl border border-border-default bg-surface-0 p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="font-mono font-semibold text-fg-editor truncate">{repo.repo_id}</div>
                <div className="text-[10px] font-mono text-fg-subtle">
                  {repo.downloads.toLocaleString()} downloads · ★ {repo.likes.toLocaleString()}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void inspectRepo(repo.repo_id)}
                className="shrink-0 rounded-md border border-border-default bg-surface-2 px-2.5 py-1 text-[10.5px] font-mono text-fg-editor hover:bg-surface-3 cursor-pointer"
              >
                {expandedRepo === repo.repo_id ? 'Hide Quants' : 'View Quants'}
              </button>
            </div>

            {expandedRepo === repo.repo_id && (
              <div className="border-t border-border-subtle pt-2 space-y-1">
                {loadingFiles ? (
                  <div className="flex items-center gap-1.5 text-[11px] text-fg-subtle font-mono py-2">
                    <Loader2 size={12} className="animate-spin" /> Inspecting GGUF quant files…
                  </div>
                ) : (
                  repoFiles
                    .filter((f) => !f.is_mmproj)
                    .filter((f) => !fitsOnly || !memLimitBytes || f.size_bytes === 0 || f.size_bytes <= memLimitBytes * 0.85)
                    .map((f) => (
                      <div key={f.rfilename} className="flex items-center justify-between gap-2 rounded-lg bg-surface-1 px-2.5 py-1.5 font-mono text-[10.5px]">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="truncate text-fg-editor">{f.rfilename}</span>
                          {f.quant && (
                            <span className="px-1 py-0.5 rounded bg-surface-2 text-[9px] text-fg-muted shrink-0">
                              {f.quant}
                            </span>
                          )}
                          {f.is_recommended && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-task-active/15 text-task-active text-[9px] shrink-0">
                              <Sparkles size={9} /> Recommended
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-fg-subtle">
                            {f.size_bytes > 0 ? `${(f.size_bytes / 1024 ** 3).toFixed(1)}G` : ''}
                          </span>
                          <button
                            type="button"
                            onClick={() => void triggerDownload(repo.repo_id, f.rfilename)}
                            className="inline-flex items-center gap-1 rounded bg-fg-editor px-2 py-0.5 text-[10px] font-semibold text-canvas hover:opacity-90 cursor-pointer"
                          >
                            {downloads.some((d) => d.file_name === f.rfilename.split('/').pop() && d.status === 'completed') ? (
                              <><Check size={10} /> Saved</>
                            ) : (
                              <><Download size={10} /> Pull</>
                            )}
                          </button>
                        </div>
                      </div>
                    ))
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
