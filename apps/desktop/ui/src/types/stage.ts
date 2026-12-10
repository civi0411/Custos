import type { ComponentType, ReactNode } from 'react';
import type { Task } from './domain';

/**
 * Core Stage artifact kinds guaranteed to render even when all optional pods
 * (Coding, Research, Quant) are uninstalled or hibernated (Law L4).
 */
export type StageCoreKind =
  | 'html'
  | 'react'
  | 'svg'
  | 'mermaid'
  | 'markdown'
  | 'code'
  | 'csv'
  | 'diff';

export type StageArtifactSource = 'version' | 'blackboard' | 'turn';

/** Unified pointer across chat chips, Blackboard cards, Task deliverables, and Stage Shelf. */
export interface ArtifactRef {
  source: StageArtifactSource;
  id: string;
  version?: number;
  title?: string;
  kind?: StageCoreKind | string;
  domain?: string;
  workbenchId?: string;
  workspaceId?: string;
  taskId?: string;
  roomId?: string;
  sessionId?: string;
}

export interface StageArtifact {
  /** Render/lookup key, e.g. `${artifactId}:v${version}` */
  key: string;
  artifactId: string;
  title: string;
  kind: StageCoreKind;
  /** Optional pod-owned domain identifier (e.g. 'quant.tearsheet', 'coding.patch'). */
  domain?: string;
  language?: string;
  mime?: string;
  content: string;
  structured?: Record<string, any> | null;
  digest?: string;
  sourceUrr?: string;
  casSha256?: string;
  version: number;
  versionsCount?: number;
  updatedAt?: string;
  createdAt?: number;
  streaming?: boolean;
  source: 'tool' | 'fenced' | 'blackboard' | 'version';
  /** ScopeEnvelope fields */
  workbenchId?: string;
  workspaceId?: string;
  taskId?: string;
  roomId?: string;
  sessionId?: string;
  runId?: string;
  author?: 'agent' | 'human';
  authorPersonaId?: string;
}

/** Strict 2-tier risk model; forbidden actions cannot be declared on Stage. */
export type StageActionRisk = 'safe' | 'confirm';

export interface StageConfirmRequest {
  title: string;
  summary: string;
  confirmLabel?: string;
}

export interface StageHost {
  openTab: (
    workbench: 'copilot' | 'engineering' | 'research' | 'quant',
    tab: string,
    opts?: { url?: string; title?: string; resourceId?: string; workspaceId?: string },
  ) => void;
  attachContext: (label: string, text: string, sessionId?: string) => void;
  pinToBlackboard: (artifact: StageArtifact) => Promise<void>;
  askAgent: (draft: string, sessionId?: string) => void;
  handoffToBoss: (artifact: StageArtifact, prompt?: string) => void;
  createTask: (params: { title: string; description?: string; workspaceId?: string; packId?: string }) => Promise<Task | null>;
  saveVersion: (artifact: StageArtifact, content: string) => Promise<StageArtifact | null>;
  confirm: (req: StageConfirmRequest) => Promise<boolean>;
  toast: (msg: string) => void;
}

export interface StageDomainDescriptor {
  domain: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  render?: (artifact: StageArtifact, host: StageHost) => ReactNode;
  lineage?: (artifact: StageArtifact, host: StageHost) => ReactNode;
  badge?: (artifact: StageArtifact) => string | undefined;
}

export interface StageActionDescriptor {
  id: string;
  label: string;
  /** Matches `artifact.domain` or `artifact.kind` (or '*' for any pod artifact). */
  appliesTo: string[];
  risk: StageActionRisk;
  summary: (artifact: StageArtifact, input?: unknown) => string;
  visible?: (artifact: StageArtifact) => boolean;
  run: (artifact: StageArtifact, host: StageHost, input?: unknown) => Promise<void>;
}

export interface StageContribution {
  workbenchId: string;
  domains: StageDomainDescriptor[];
  actions: StageActionDescriptor[];
  primaryAction?: (artifact: StageArtifact) => string | undefined;
  authorGuidance?: string;
}
