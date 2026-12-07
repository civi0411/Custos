import React, { useCallback, useEffect, useState } from 'react';
import type { MobileFileEntry, MobileFileSearchMatch } from '@mobile-core/index';
import { useMobileCore } from '../../providers/MobileCoreProvider';
import { BottomSearchBar } from '../../components/BottomSearchBar';
import {
  BackIcon,
  CheckIcon,
  CloseIcon,
  CopyIcon,
  FileIcon,
  FolderIcon,
  PlusIcon,
} from '../../components/MobileIcons';

function formatFileSize(bytes?: number): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * File Explorer Sheet with 1-level directory navigation, `..` parent button,
 * repo-wide search (`v1.workspace.files.search`), `+ File` / `+ Folder` creation,
 * line-numbered reader + inline `Edit` / `Save`, and "Send @file to Chat".
 */
export const MobileFileExplorerDrawer: React.FC<{
  workspaceId: string;
  workspaceName: string;
  onClose: () => void;
  onMentionFileInChat: (filePath: string) => void;
}> = ({ workspaceId, workspaceName: _workspaceName, onClose, onMentionFileInChat }) => {
  const { core, showToast } = useMobileCore();
  const [currentDir, setCurrentDir] = useState('');
  const [entries, setEntries] = useState<MobileFileEntry[]>([]);
  const [query, setQuery] = useState('');
  const [searchMatches, setSearchMatches] = useState<MobileFileSearchMatch[] | null>(null);
  const [searching, setSearching] = useState(false);

  const [createMode, setCreateMode] = useState<'file' | 'folder' | null>(null);
  const [createName, setCreateName] = useState('');

  const [preview, setPreview] = useState<{ path: string; content: string } | null>(null);
  const [editing, setEditing] = useState(false);
  const [editDraft, setEditDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [wrap, setWrap] = useState(false);

  const loadDir = useCallback(
    async (dir: string) => {
      try {
        const list = await core.sourceControl.listFiles(workspaceId, dir || undefined);
        setEntries(list);
        setCurrentDir(dir);
      } catch (e) {
        showToast(e instanceof Error ? e.message : String(e));
      }
    },
    [core.sourceControl, showToast, workspaceId],
  );

  useEffect(() => {
    void loadDir('');
  }, [loadDir]);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setSearchMatches(null);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const t = setTimeout(() => {
      void core.sourceControl
        .searchFiles(workspaceId, q)
        .then((matches) => {
          if (!cancelled) setSearchMatches(matches);
        })
        .catch(() => {
          if (!cancelled) setSearchMatches(null);
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [core.sourceControl, query, workspaceId]);

  const openFile = async (path: string, startInEdit = false) => {
    try {
      const content = await core.sourceControl.readFile(workspaceId, path);
      setPreview({ path, content });
      setEditDraft(content);
      setEditing(startInEdit);
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e));
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = createName.trim().replace(/^\/+|\/+$/g, '');
    if (!cleanName || !createMode) return;
    const fullPath = currentDir ? `${currentDir}/${cleanName}` : cleanName;
    try {
      if (createMode === 'folder') {
        await core.sourceControl.createDirectory(workspaceId, fullPath);
        showToast(`Created folder ${cleanName}`);
        setCreateMode(null);
        setCreateName('');
        await loadDir(fullPath);
      } else {
        await core.sourceControl.writeFile(workspaceId, fullPath, '');
        showToast(`Created ${cleanName}`);
        setCreateMode(null);
        setCreateName('');
        await loadDir(currentDir);
        setPreview({ path: fullPath, content: '' });
        setEditDraft('');
        setEditing(true);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSaveEdit = async () => {
    if (!preview) return;
    setSaving(true);
    try {
      await core.sourceControl.writeFile(workspaceId, preview.path, editDraft);
      setPreview({ path: preview.path, content: editDraft });
      setEditing(false);
      showToast('File saved');
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const segments = currentDir.split('/').filter(Boolean);
  const parentDir = segments.slice(0, -1).join('/');
  const filtered = query.trim()
    ? entries.filter((e) => e.path.toLowerCase().includes(query.trim().toLowerCase()))
    : entries;

  return (
    <div className="mob-sheet-backdrop" onClick={onClose}>
      <div
        className="mob-sheet"
        style={{ height: '90dvh', maxHeight: '90dvh', display: 'flex', flexDirection: 'column', gap: 10, paddingBottom: 0 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          {preview ? (
            <button
              type="button"
              onClick={() => {
                setPreview(null);
                setEditing(false);
              }}
              className="mob-btn"
              style={{ minHeight: 36, width: 36, padding: 0 }}
            >
              <BackIcon size={16} />
            </button>
          ) : null}
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 15.5, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {preview ? preview.path.split('/').pop() : 'Files'}
            </div>
          </div>
          {preview && (
            <button
              type="button"
              onClick={() => {
                onMentionFileInChat(`@${preview.path} `);
                onClose();
              }}
              className="mob-btn mob-btn-primary"
              style={{ minHeight: 36, fontSize: 12 }}
            >
              Send to Chat
            </button>
          )}
          <button type="button" aria-label="Close files" onClick={onClose} className="mob-btn" style={{ minHeight: 36, width: 36, padding: 0 }}>
            <CloseIcon size={16} />
          </button>
        </div>

        {preview ? (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span className="mob-mono" style={{ fontSize: 11.5, color: 'var(--fg-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {preview.path}
              </span>
              <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                {editing ? (
                  <>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleSaveEdit()}
                      className="mob-btn mob-btn-primary"
                      style={{ minHeight: 34, padding: '0 10px', fontSize: 11.5 }}
                    >
                      <CheckIcon size={13} /> {saving ? 'Saving…' : 'Save'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditDraft(preview.content);
                        setEditing(false);
                      }}
                      className="mob-pill"
                      style={{ minHeight: 34, fontSize: 11 }}
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setEditDraft(preview.content);
                        setEditing(true);
                      }}
                      className="mob-pill"
                      style={{ minHeight: 34, fontSize: 11, color: 'var(--accent)', borderColor: 'var(--accent)' }}
                    >
                      Edit
                    </button>
                    <button type="button" onClick={() => setWrap((v) => !v)} className="mob-pill" style={{ minHeight: 34, fontSize: 11 }}>
                      {wrap ? 'Unwrap' : 'Wrap'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(preview.content);
                        showToast('Copied file contents');
                      }}
                      className="mob-pill"
                      style={{ minHeight: 34, fontSize: 11 }}
                    >
                      <CopyIcon size={12} /> Copy
                    </button>
                  </>
                )}
              </div>
            </div>

            {editing ? (
              <textarea
                value={editDraft}
                onChange={(e) => setEditDraft(e.target.value)}
                spellCheck={false}
                autoCapitalize="none"
                autoCorrect="off"
                className="mob-input mob-mono"
                style={{
                  flex: 1,
                  minHeight: 0,
                  marginBottom: 14,
                  fontSize: 16,
                  lineHeight: 1.5,
                  resize: 'none',
                  background: 'var(--surface-0)',
                }}
              />
            ) : (
              <div
                className="mob-mono"
                style={{
                  flex: 1,
                  minHeight: 0,
                  overflow: 'auto',
                  borderRadius: 11,
                  border: '1px solid var(--border-default)',
                  background: 'var(--surface-0)',
                  padding: '8px 10px',
                  fontSize: 11.5,
                  lineHeight: 1.55,
                  display: 'flex',
                  marginBottom: 14,
                }}
              >
                {!wrap && (
                  <div
                    aria-hidden="true"
                    style={{
                      userSelect: 'none',
                      paddingRight: 10,
                      marginRight: 10,
                      borderRight: '1px solid var(--border-subtle)',
                      color: 'var(--fg-muted)',
                      textAlign: 'right',
                      flexShrink: 0,
                    }}
                  >
                    {preview.content.split('\n').map((_, idx) => (
                      <div key={idx}>{idx + 1}</div>
                    ))}
                  </div>
                )}
                <pre style={{ margin: 0, flex: 1, whiteSpace: wrap ? 'pre-wrap' : 'pre' }}>
                  {preview.content}
                </pre>
              </div>
            )}
          </>
        ) : (
          <>
            {/* Navigation & Quick Create Bar */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
              <div className="mob-scroll-x" style={{ flex: 1, minWidth: 0 }}>
                {segments.length > 0 ? (
                  <>
                    <button
                      type="button"
                      onClick={() => void loadDir(parentDir)}
                      className="mob-pill mob-mono"
                      style={{ minHeight: 34, fontSize: 11.5 }}
                    >
                      ..
                    </button>
                    <button
                      type="button"
                      onClick={() => void loadDir('')}
                      className="mob-pill mob-mono"
                      style={{ minHeight: 34, fontSize: 11.5 }}
                    >
                      /
                    </button>
                    {segments.map((seg, i) => {
                      const sub = segments.slice(0, i + 1).join('/');
                      return (
                        <button
                          key={sub}
                          type="button"
                          onClick={() => void loadDir(sub)}
                          className="mob-pill mob-mono"
                          style={{
                            minHeight: 34,
                            fontSize: 11.5,
                            color: i === segments.length - 1 ? 'var(--accent)' : undefined,
                          }}
                        >
                          {seg}
                        </button>
                      );
                    })}
                  </>
                ) : (
                  <span className="mob-mono" style={{ fontSize: 11.5, color: 'var(--fg-muted)' }}>
                    / (root)
                  </span>
                )}
              </div>
              <div style={{ display: 'flex', gap: 5, flexShrink: 0 }}>
                <button
                  type="button"
                  onClick={() => setCreateMode((m) => (m === 'file' ? null : 'file'))}
                  className="mob-pill"
                  style={{ minHeight: 34, fontSize: 11.5, color: createMode === 'file' ? 'var(--accent)' : undefined }}
                >
                  <PlusIcon size={12} /> File
                </button>
                <button
                  type="button"
                  onClick={() => setCreateMode((m) => (m === 'folder' ? null : 'folder'))}
                  className="mob-pill"
                  style={{ minHeight: 34, fontSize: 11.5, color: createMode === 'folder' ? 'var(--accent)' : undefined }}
                >
                  <PlusIcon size={12} /> Folder
                </button>
              </div>
            </div>

            {createMode && (
              <form onSubmit={handleCreateSubmit} style={{ display: 'flex', gap: 7 }}>
                <input
                  type="text"
                  value={createName}
                  onChange={(e) => setCreateName(e.target.value)}
                  placeholder={createMode === 'folder' ? 'New folder name…' : 'New file name (e.g. notes.md)…'}
                  autoCapitalize="none"
                  autoCorrect="off"
                  className="mob-input mob-mono"
                  style={{ flex: 1, fontSize: 16 }}
                />
                <button type="submit" disabled={!createName.trim()} className="mob-btn mob-btn-primary">
                  Create
                </button>
              </form>
            )}

            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 7 }}>
              {query.trim().length >= 2 && searchMatches && searchMatches.length > 0 ? (
                <>
                  <div style={{ fontSize: 11, fontWeight: 650, color: 'var(--fg-muted)', textTransform: 'uppercase' }}>
                    Repo Search Matches ({searchMatches.length})
                  </div>
                  {searchMatches.map((m, idx) => (
                    <button
                      key={`${m.path}:${m.line}:${idx}`}
                      type="button"
                      onClick={() => void openFile(m.path)}
                      className="mob-card"
                      style={{ width: '100%', textAlign: 'left', cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 4, padding: '9px 11px' }}
                    >
                      <div className="mob-mono" style={{ fontSize: 12, fontWeight: 650, color: 'var(--accent)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {m.path}:{m.line}
                      </div>
                      {m.text && (
                        <div className="mob-mono" style={{ fontSize: 11, color: 'var(--fg-subtle)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {m.text.trim()}
                        </div>
                      )}
                    </button>
                  ))}
                </>
              ) : (
                <>
                  {searching && (
                    <div style={{ fontSize: 11.5, color: 'var(--fg-muted)' }}>Searching repository…</div>
                  )}
                  {filtered.map((entry) => {
                    const sizeStr = !entry.isDir ? formatFileSize(entry.size) : '';
                    return (
                      <button
                        key={entry.path}
                        type="button"
                        onClick={async () => {
                          if (entry.isDir) {
                            await loadDir(entry.path);
                          } else {
                            await openFile(entry.path);
                          }
                        }}
                        className="mob-card"
                        style={{ width: '100%', textAlign: 'left', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 9, padding: '10px 12px' }}
                      >
                        {entry.isDir ? (
                          <FolderIcon size={16} color="var(--accent)" />
                        ) : (
                          <FileIcon size={16} color="var(--fg-muted)" />
                        )}
                        <span className="mob-mono" style={{ fontSize: 12.5, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {entry.name}
                          {entry.isDir ? '/' : ''}
                        </span>
                        {sizeStr && (
                          <span className="mob-mono" style={{ fontSize: 11, color: 'var(--fg-muted)', flexShrink: 0 }}>
                            {sizeStr}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </>
              )}
            </div>

            <BottomSearchBar value={query} onChange={setQuery} placeholder="Search repo files & code…" />
          </>
        )}
      </div>
    </div>
  );
};
