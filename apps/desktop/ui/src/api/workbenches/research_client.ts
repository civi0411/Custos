import type {
  Task,
  ResearchSynthesisProposal,
  SaveSynthesisProposalParams,
  HandoffToCodingParams,
  HandoffToCodingResult,
} from '@/types/domain';
import type {
  SourceRecord,
  PassageAnchor,
  ResearchClaim,
  ResearchExperimentRun,
  ArtifactLineageNode,
  ResearchRecipe,
  ResearchExecutionRecord,
  CheckpointResumeAssessment,
  AnnotationRecord,
} from '@/types/research';
import {
  fromDaemon,
  toDaemon,
  annotationFromWire,
  annotationToWire,
} from '../normalizers';
import type { DaemonTransport } from './quant_client';

export interface ResearchSourceLookupResult {
  title: string;
  authors: string[];
  year: number;
  doi?: string;
  url?: string;
  abstract_text?: string;
}

function normalizeClaimFromWire(raw: unknown): ResearchClaim {
  const c = fromDaemon<ResearchClaim>(raw);
  return {
    ...c,
    level: String(c.level || 'l0_ungrounded').toUpperCase() as ResearchClaim['level'],
    evidenceLinks: Array.isArray(c.evidenceLinks)
      ? c.evidenceLinks.map((lnk) => ({
          ...lnk,
          relation: String(lnk.relation || 'supports').toUpperCase() as ResearchClaim['evidenceLinks'][number]['relation'],
        }))
      : [],
  };
}

function claimToWire(claim: ResearchClaim): Record<string, any> {
  const wire = toDaemon(claim);
  wire.level = String(claim.level || 'L0_UNGROUNDED').toLowerCase();
  wire.created_at = claim.createdAt > 1e12 ? Math.floor(claim.createdAt / 1000) : claim.createdAt;
  if (Array.isArray(wire.evidence_links)) {
    wire.evidence_links = wire.evidence_links.map((lnk: any) => ({
      ...lnk,
      relation: String(lnk?.relation || 'supports').toLowerCase(),
    }));
  }
  return wire;
}

function normalizeProposalFromWire(p: ResearchSynthesisProposal): ResearchSynthesisProposal {
  if (!p) return p;
  return {
    ...p,
    claims: Array.isArray(p.claims)
      ? p.claims.map((c) => ({
          ...c,
          level: String(c.level || 'l0_ungrounded').toUpperCase() as any,
        }))
      : [],
  };
}

export class ResearchClient {
  constructor(private transport: DaemonTransport) {}

  async listResearchSources(): Promise<SourceRecord[]> {
    return fromDaemon<SourceRecord[]>(
      await this.transport.request<unknown>('v1.research.sources.list', {})
    );
  }

  async lookupResearchSource(identifier: string): Promise<ResearchSourceLookupResult> {
    return this.transport.request<ResearchSourceLookupResult>('v1.research.sources.lookup', {
      identifier,
    });
  }

  async saveResearchSource(source: SourceRecord): Promise<{ saved: boolean; id: string }> {
    const wire = toDaemon(source);
    wire.created_at = source.createdAt > 1e12 ? Math.floor(source.createdAt / 1000) : source.createdAt;
    return this.transport.request<{ saved: boolean; id: string }>(
      'v1.research.sources.save',
      wire
    );
  }

  async listResearchAnchors(sourceId: string): Promise<PassageAnchor[]> {
    return fromDaemon<PassageAnchor[]>(
      await this.transport.request<unknown>('v1.research.anchors.list', { source_id: sourceId })
    );
  }

  async saveResearchAnchor(anchor: PassageAnchor): Promise<{ saved: boolean; id: string }> {
    return this.transport.request<{ saved: boolean; id: string }>(
      'v1.research.anchors.save',
      toDaemon(anchor)
    );
  }

  async listResearchClaims(): Promise<ResearchClaim[]> {
    const raw = await this.transport.request<unknown[]>('v1.research.claims.list', {});
    return Array.isArray(raw) ? raw.map(normalizeClaimFromWire) : [];
  }

  async saveResearchClaim(claim: ResearchClaim): Promise<{ saved: boolean; id: string }> {
    return this.transport.request<{ saved: boolean; id: string }>(
      'v1.research.claims.save',
      claimToWire(claim)
    );
  }

  async listResearchRuns(): Promise<ResearchExperimentRun[]> {
    return fromDaemon<ResearchExperimentRun[]>(
      await this.transport.request<unknown>('v1.research.runs.list', {})
    );
  }

  async saveResearchRun(run: ResearchExperimentRun): Promise<{ saved: boolean; run_id: string }> {
    return this.transport.request<{ saved: boolean; run_id: string }>(
      'v1.research.runs.save',
      toDaemon(run)
    );
  }

  async listResearchArtifactLineage(artifactPath: string): Promise<ArtifactLineageNode[]> {
    return fromDaemon<ArtifactLineageNode[]>(
      await this.transport.request<unknown>('v1.research.lineage.list', {
        artifact_path: artifactPath,
      })
    );
  }

  async handoffClaimToCoding(
    claimId: string,
    statement: string
  ): Promise<{ handoff_status: string; task: Task }> {
    return this.transport.request<{ handoff_status: string; task: Task }>(
      'v1.research.handoff_coding',
      {
        claim_id: claimId,
        statement,
      }
    );
  }

  async listResearchRecipes(): Promise<ResearchRecipe[]> {
    return fromDaemon<ResearchRecipe[]>(
      await this.transport.request<unknown>('v1.research.recipes.list', {})
    );
  }

  async saveResearchRecipe(recipe: ResearchRecipe): Promise<{ saved: boolean; id: string }> {
    return this.transport.request<{ saved: boolean; id: string }>(
      'v1.research.recipes.save',
      toDaemon(recipe)
    );
  }

  async getResearchRecipe(recipeId: string): Promise<ResearchRecipe> {
    return fromDaemon<ResearchRecipe>(
      await this.transport.request<unknown>('v1.research.recipes.get', { recipe_id: recipeId })
    );
  }

  async listResearchExecutions(recipeId: string): Promise<ResearchExecutionRecord[]> {
    return fromDaemon<ResearchExecutionRecord[]>(
      await this.transport.request<unknown>('v1.research.executions.list', {
        recipe_id: recipeId,
      })
    );
  }

  async getResearchExecution(executionId: string): Promise<ResearchExecutionRecord> {
    return fromDaemon<ResearchExecutionRecord>(
      await this.transport.request<unknown>('v1.research.executions.get', {
        execution_id: executionId,
      })
    );
  }

  async assessResearchResume(executionId: string): Promise<CheckpointResumeAssessment> {
    return fromDaemon<CheckpointResumeAssessment>(
      await this.transport.request<unknown>('v1.research.executions.resume.assess', {
        execution_id: executionId,
      })
    );
  }

  async listResearchAnnotations(artifactId: string, version?: number): Promise<AnnotationRecord[]> {
    const records = await this.transport.request<unknown[]>('v1.research.annotations.list', {
      artifact_id: artifactId,
      version,
    });
    return records.map(annotationFromWire);
  }

  async saveResearchAnnotation(annotation: AnnotationRecord): Promise<{ saved: boolean; id: string }> {
    return this.transport.request<{ saved: boolean; id: string }>(
      'v1.research.annotations.save',
      annotationToWire(annotation)
    );
  }

  async listSynthesisProposals(): Promise<ResearchSynthesisProposal[]> {
    const items = await this.transport.request<ResearchSynthesisProposal[]>('v1.synthesis.proposals.list', {});
    return Array.isArray(items) ? items.map(normalizeProposalFromWire) : [];
  }

  async getSynthesisProposal(id: string): Promise<ResearchSynthesisProposal | null> {
    const item = await this.transport.request<ResearchSynthesisProposal | null>('v1.synthesis.proposals.get', {
      id,
    });
    return item ? normalizeProposalFromWire(item) : null;
  }

  async saveSynthesisProposal(
    params: SaveSynthesisProposalParams
  ): Promise<ResearchSynthesisProposal> {
    return this.transport.request<ResearchSynthesisProposal>(
      'v1.synthesis.proposals.save',
      params
    );
  }

  async executeSynthesisHandoff(params: HandoffToCodingParams): Promise<HandoffToCodingResult> {
    return this.transport.request<HandoffToCodingResult>('v1.synthesis.handoff.execute', params);
  }

  async upsertResearchVectors(params: {
    index_id?: string;
    dim?: number;
    entries: Array<{ id: string; vector: number[] }>;
  }): Promise<{ index_id: string; dim: number; total_vectors: number; bytes: number }> {
    return this.transport.request('v1.research.index.upsert_vectors', params);
  }

  async searchResearchVectors(params: {
    index_id?: string;
    query: number[];
    top_k?: number;
  }): Promise<{ index_id: string; executed_in: string; hits: Array<{ id: string; score: number }> }> {
    return this.transport.request('v1.research.index.search_vectors', params);
  }

  async rebuildResearchVectorIndex(
    indexId: string = 'literature_passages'
  ): Promise<{ index_id: string; dim: number; total_vectors: number; bytes: number }> {
    return this.transport.request('v1.research.index.rebuild_from_sources', { index_id: indexId });
  }
}
