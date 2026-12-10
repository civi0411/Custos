import React from 'react';
import { Save, Tag } from 'lucide-react';
import { MarkdownViewer } from '@/components/viewer/MarkdownViewer';

interface NotesEditorSurfaceProps {
  title: string;
  tagsInput: string;
  content: string;
  viewMode: 'edit' | 'preview' | 'split';
  isDirty: boolean;
  isSaving: boolean;
  onTitleChange: (value: string) => void;
  onTagsChange: (value: string) => void;
  onContentChange: (value: string) => void;
  onSave: () => void;
}

export const NotesEditorSurface: React.FC<NotesEditorSurfaceProps> = ({
  title,
  tagsInput,
  content,
  viewMode,
  isDirty,
  isSaving,
  onTitleChange,
  onTagsChange,
  onContentChange,
  onSave,
}) => (
  <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-[var(--color-canvas)]">
    <div className="border-b border-[var(--color-border-default)] bg-[var(--color-surface-1)] px-4 py-2.5">
      <div className="flex flex-wrap items-center gap-3">
        <input
          type="text"
          aria-label="Note title"
          placeholder="Note Title"
          value={title}
          onChange={(event) => onTitleChange(event.target.value)}
          className="min-w-0 flex-1 bg-transparent text-sm font-semibold text-[var(--color-editor-fg)] placeholder:text-[var(--color-fg-subtle)] focus:outline-none"
        />
        {isDirty && (
          <button
            type="button"
            onClick={onSave}
            disabled={isSaving}
            className="flex items-center gap-1 rounded-md bg-workbench-accent px-2.5 py-1 text-xs font-semibold text-on-accent shadow-sm transition hover:opacity-90"
            title="Save now"
          >
            <Save className="h-3 w-3 text-on-accent" />
            Save
          </button>
        )}
      </div>
      <div className="mt-1.5 flex items-center gap-2">
        <Tag aria-hidden="true" className="h-3 w-3 shrink-0 text-[var(--color-fg-subtle)]" />
        <input
          type="text"
          aria-label="Note tags"
          placeholder="Tags (comma-separated, e.g. task, prompt, experiment)"
          value={tagsInput}
          onChange={(event) => onTagsChange(event.target.value)}
          className="w-full bg-transparent text-[11px] text-[var(--color-fg-muted)] placeholder:text-[var(--color-fg-subtle)] focus:outline-none"
        />
      </div>
    </div>
    <div className="flex flex-1 overflow-hidden">
      {(viewMode === 'edit' || viewMode === 'split') && (
        <div className={`h-full flex-1 overflow-y-auto p-4 ${viewMode === 'split' ? 'border-r border-[var(--color-border-default)]' : ''}`}>
          <textarea
            value={content}
            onChange={(event) => onContentChange(event.target.value)}
            aria-label="Note content"
            placeholder="Start writing markdown notes..."
            className="h-full w-full resize-none bg-transparent font-mono text-xs leading-relaxed text-[var(--color-editor-fg)] placeholder:text-[var(--color-fg-subtle)] focus:outline-none"
          />
        </div>
      )}
      {(viewMode === 'preview' || viewMode === 'split') && (
        <div className="h-full flex-1 overflow-y-auto p-6">
          <MarkdownViewer content={content || '*No content yet*'} embedded />
        </div>
      )}
    </div>
  </div>
);
