import React, { useEffect, useState } from 'react';
import { Pencil, Save, Send, X } from 'lucide-react';
import { ArtifactCodeView } from '@/components/chat/artifacts/ArtifactCodeAndDiffView';
import type { StageArtifact } from '@/types/stage';

const LazyMathMarkdownView = React.lazy(() => import('@/components/chat/MathMarkdownView'));

interface StageBodyInteractiveProps {
  artifact: StageArtifact;
  viewMode: 'code' | 'markdown';
  onAskSelection: (selectedText: string) => void;
  onSaveHumanEdit: (nextContent: string) => Promise<void>;
}

export const StageInteractiveTextView: React.FC<StageBodyInteractiveProps> = ({
  artifact,
  viewMode,
  onAskSelection,
  onSaveHumanEdit,
}) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(artifact.content);
  const [saving, setSaving] = useState(false);
  const [selectedSnippet, setSelectedSnippet] = useState('');

  useEffect(() => {
    setDraft(artifact.content);
    setEditing(false);
    setSelectedSnippet('');
  }, [artifact.key, artifact.content]);

  const handleMouseUp = () => {
    const sel = window.getSelection()?.toString().trim() ?? '';
    setSelectedSnippet(sel.slice(0, 2000));
  };

  const handleSave = async () => {
    if (saving || !draft.trim()) return;
    setSaving(true);
    try {
      await onSaveHumanEdit(draft);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden">
      {(editing || selectedSnippet) ? (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border-subtle/70 bg-surface-1/60 px-3 py-1 text-[11px]">
          <div className="flex items-center gap-2">
            {selectedSnippet && !editing && (
              <button
                type="button"
                onClick={() => {
                  onAskSelection(selectedSnippet);
                  setSelectedSnippet('');
                }}
                className="inline-flex items-center gap-1 rounded bg-workbench-accent px-2 py-0.5 text-[10.5px] font-medium text-on-accent hover:opacity-90 cursor-pointer"
              >
                <Send className="size-2.5" />
                Edit Selection
              </button>
            )}
          </div>
          {editing && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setDraft(artifact.content);
                  setEditing(false);
                }}
                className="inline-flex items-center gap-1 rounded border border-border-subtle px-2 py-0.5 text-[10.5px] text-fg-muted hover:bg-surface-2 cursor-pointer"
              >
                <X className="size-3" />
                Cancel
              </button>
              <button
                type="button"
                disabled={saving || draft === artifact.content}
                onClick={() => void handleSave()}
                className="inline-flex items-center gap-1 rounded bg-workbench-accent px-2.5 py-0.5 text-[10.5px] font-medium text-on-accent hover:opacity-90 disabled:opacity-45 cursor-pointer"
              >
                <Save className="size-3" />
                {saving ? 'Saving…' : `Save v${artifact.version + 1}`}
              </button>
            </div>
          )}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="absolute right-2.5 top-2 z-10 inline-flex items-center gap-1 rounded border border-border-subtle bg-surface-1/90 px-2 py-0.5 text-[10.5px] text-fg-default shadow-xs backdrop-blur-xs hover:bg-surface-2 cursor-pointer"
          title="Edit artifact inline and save as human revision"
        >
          <Pencil className="size-2.5" />
          Edit
        </button>
      )}

      {editing ? (
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          spellCheck={false}
          className="h-full w-full flex-1 resize-none bg-surface-0 p-3 font-mono text-[12px] leading-relaxed text-fg-editor outline-none"
        />
      ) : viewMode === 'code' ? (
        <div className="min-h-0 flex-1 overflow-hidden" onMouseUp={handleMouseUp}>
          <ArtifactCodeView content={artifact.content} kind={artifact.kind} language={artifact.language} />
        </div>
      ) : (
        <div className="h-full flex-1 overflow-y-auto px-4 py-3 text-[13px] leading-relaxed text-fg-editor" onMouseUp={handleMouseUp}>
          <React.Suspense fallback={<div className="text-xs text-fg-muted">Rendering document…</div>}>
            <LazyMathMarkdownView renderedText={artifact.content} />
          </React.Suspense>
        </div>
      )}
    </div>
  );
};
