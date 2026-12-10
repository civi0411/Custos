import React from 'react';
import { ArrowUpRight, Blocks, Code2, FileDiff, FileText, GitFork, Globe, Loader2, Shapes, Table2 } from 'lucide-react';
import type { ArtifactKind, ArtifactRecord } from './artifactTypes';

export function artifactKindIcon(kind: ArtifactKind) {
  switch (kind) {
    case 'html':
      return Globe;
    case 'react':
      return Blocks;
    case 'svg':
      return Shapes;
    case 'mermaid':
      return GitFork;
    case 'code':
      return Code2;
    case 'csv':
      return Table2;
    case 'diff':
      return FileDiff;
    default:
      return FileText;
  }
}

export function artifactKindLabel(kind: ArtifactKind, language?: string): string {
  if (kind === 'code' && language) return language.toUpperCase();
  switch (kind) {
    case 'html':
      return 'HTML';
    case 'react':
      return 'React';
    case 'svg':
      return 'SVG';
    case 'mermaid':
      return 'Diagram';
    case 'code':
      return 'Code';
    case 'csv':
      return 'CSV';
    case 'diff':
      return 'Diff';
    default:
      return 'Document';
  }
}

export const ArtifactChipCard: React.FC<{
  artifact: ArtifactRecord;
  active?: boolean;
  onOpen: (artifact: ArtifactRecord) => void;
}> = ({ artifact, active = false, onOpen }) => {
  const Icon = artifactKindIcon(artifact.kind);
  return (
    <button
      type="button"
      onClick={() => onOpen(artifact)}
      aria-label={`Open artifact ${artifact.title}`}
      className={`group flex w-full max-w-[440px] items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition cursor-pointer ${
        active
          ? 'border-workbench-accent/60 bg-workbench-accent/10 shadow-sm'
          : 'border-border-subtle bg-surface-1/90 hover:border-border-emphasis hover:bg-surface-2/80'
      }`}
    >
      <span
        className={`flex size-8 shrink-0 items-center justify-center rounded-lg border ${
          active
            ? 'border-workbench-accent/40 bg-workbench-accent/15 text-workbench-accent'
            : 'border-border-subtle bg-surface-2 text-fg-editor'
        }`}
      >
        <Icon className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[12.5px] font-semibold text-fg-editor">{artifact.title}</span>
        <span className="flex items-center gap-1.5 text-[10.5px] text-fg-muted">
          <span className="font-mono uppercase">{artifactKindLabel(artifact.kind, artifact.language)}</span>
          <span>·</span>
          <span className="font-mono">v{artifact.version}</span>
          <span>·</span>
          {artifact.streaming ? (
            <span className="inline-flex items-center gap-1 text-task-active">
              <Loader2 className="size-2.5 animate-spin" />
              Streaming…
            </span>
          ) : (
            <span>{active ? 'Viewing in canvas' : 'Click to open Artifact'}</span>
          )}
        </span>
      </span>
      <ArrowUpRight className="size-3.5 shrink-0 text-fg-subtle group-hover:text-fg-editor transition" />
    </button>
  );
};
