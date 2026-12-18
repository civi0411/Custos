import type React from 'react';
import {
  Activity,
  FileCode,
  FlaskConical,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import type { OrcaTabId } from '@/components/workbenches/workbenchResources';
import type { StageArtifact } from '@/types/stage';
import type { GroundedTokenKind, ParsedGroundedToken } from './remarkGroundedTokens';

export interface GroundedTokenSummary {
  kind: GroundedTokenKind;
  id: string;
  verified: boolean;
  status: string;
  badge?: string | null;
  title: string;
  db_display_value?: string | null;
  label_mismatch: boolean;
  linked_url?: string | null;
  resolved_target_kind?: string | null;
  target_uri?: string | null;
}

export interface GroundedTokenHost {
  openStageArtifact?: (id: string, version?: number) => void;
  openTab?: (id: OrcaTabId, url?: string, title?: string, targetPane?: 'primary' | 'split') => void;
  askWhyAnchor?: (anchor: Record<string, unknown>, title: string) => void;
}

export interface GroundedTokenHandler {
  readonly kind: GroundedTokenKind;
  readonly icon: React.ElementType;
  open: (token: ParsedGroundedToken, summary: GroundedTokenSummary | undefined, host: GroundedTokenHost) => void;
  toAnchor: (token: ParsedGroundedToken) => Record<string, unknown>;
}

class GroundedTokenRegistry {
  private readonly handlers = new Map<GroundedTokenKind, GroundedTokenHandler>();

  register(handler: GroundedTokenHandler): this {
    this.handlers.set(handler.kind, handler);
    return this;
  }

  get(kind: GroundedTokenKind): GroundedTokenHandler | undefined {
    return this.handlers.get(kind);
  }

  open(token: ParsedGroundedToken, summary: GroundedTokenSummary | undefined, host: GroundedTokenHost) {
    this.handlers.get(token.kind)?.open(token, summary, host);
  }

  toAnchor(token: ParsedGroundedToken): Record<string, unknown> {
    return this.handlers.get(token.kind)?.toAnchor(token) ?? { kind: 'artifact_span', artifact_id: token.id, version: 1, start_offset: 0, end_offset: 0, exact_text: token.label || token.id };
  }
}

export const groundedTokenRegistry = new GroundedTokenRegistry()
  .register({
    kind: 'run',
    icon: FlaskConical,
    open: (t, s, host) => host.openTab?.('lab', s?.linked_url || `custos://resource/lab?attempt=${encodeURIComponent(t.id)}`, s?.title || t.id, 'split'),
    toAnchor: (t) =>
      t.id.startsWith('art_')
        ? { kind: 'artifact_span', artifact_id: t.id, version: t.version || 1, start_offset: 0, end_offset: 0, exact_text: t.label || t.id }
        : { kind: 'research_claim', claim_id: t.id, source_hash: '', start_byte: 0, end_byte: 0 },
  })
  .register({
    kind: 'artifact',
    icon: Sparkles,
    open: (t, _s, host) => {
      if (host.openStageArtifact) host.openStageArtifact(t.id, t.version);
      else host.openTab?.('stage', `custos://stage?artifact=${encodeURIComponent(t.id)}`, t.label || 'Sovereign Stage', 'split');
    },
    toAnchor: (t) => ({ kind: 'artifact_span', artifact_id: t.id, version: t.version || 1, start_offset: 0, end_offset: 0, exact_text: t.label || t.id }),
  })
  .register({
    kind: 'claim',
    icon: ShieldCheck,
    open: (t, s, host) => host.openTab?.('findings', s?.linked_url || `custos://resource/findings?claim=${encodeURIComponent(t.id)}`, s?.title || 'Claims', 'split'),
    toAnchor: (t) =>
      t.id.startsWith('art_')
        ? { kind: 'artifact_span', artifact_id: t.id, version: t.version || 1, start_offset: 0, end_offset: 0, exact_text: t.label || t.id }
        : { kind: 'research_claim', claim_id: t.id, source_hash: '', start_byte: 0, end_byte: 0 },
  })
  .register({
    kind: 'file',
    icon: FileCode,
    open: (t, s, host) => {
      const p = t.path || t.id;
      host.openTab?.('files', s?.linked_url || `custos://file?path=${encodeURIComponent(p)}`, p.split('/').pop() || p, 'split');
    },
    toAnchor: (t) => ({ kind: 'code_range', rel_path: t.path || t.id, start_line: t.line || 1, end_line: t.line || 1, block_hash: 0 }),
  })
  .register({
    kind: 'metric',
    icon: TrendingUp,
    open: (t, s, host) => {
      const strat = t.strategy || t.id;
      host.openTab?.('tearsheet', s?.linked_url || `custos://resource/tearsheet?strategy=${encodeURIComponent(strat)}`, s?.title || 'Tearsheet', 'split');
    },
    toAnchor: (t) => ({ kind: 'quant_metric', strategy_id: t.strategy || t.id, tearsheet_id: '', metric_key: t.key || 'sharpe' }),
  })
  .register({
    kind: 'entity',
    icon: Activity,
    open: (t, s, host) => {
      const targetKind = s?.resolved_target_kind;
      const uri = s?.target_uri || s?.linked_url;
      if (targetKind === 'artifact' || t.id.startsWith('art_')) {
        if (host.openStageArtifact) host.openStageArtifact(t.id, t.version);
        else host.openTab?.('stage', uri || `custos://stage?artifact=${encodeURIComponent(t.id)}`, s?.title || t.id, 'split');
      } else if (targetKind === 'run' || t.id.startsWith('attempt_')) {
        host.openTab?.('lab', uri || `custos://resource/lab?attempt=${encodeURIComponent(t.id)}`, s?.title || t.id, 'split');
      } else {
        host.openTab?.('findings', uri || 'custos://resource/findings', s?.title || t.id, 'split');
      }
    },
    toAnchor: (t) =>
      t.id.startsWith('art_')
        ? { kind: 'artifact_span', artifact_id: t.id, version: t.version || 1, start_offset: 0, end_offset: 0, exact_text: t.label || t.id }
        : { kind: 'research_claim', claim_id: t.id, source_hash: '', start_byte: 0, end_byte: 0 },
  });

export type { StageArtifact };
