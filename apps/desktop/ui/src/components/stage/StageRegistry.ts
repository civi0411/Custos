import type {
  StageActionDescriptor,
  StageArtifact,
  StageContribution,
  StageDomainDescriptor,
} from '@/types/stage';

const ALLOWED_ACTION_RISKS = new Set(['safe', 'confirm']);

function canonicalWbKey(id?: string): string {
  const s = (id || '').toLowerCase().trim();
  if (s === 'copilot' || s === 'chat' || s === 'assistant') return 'assistant';
  if (s === 'engineering' || s === 'code' || s === 'coding') return 'coding';
  return s;
}

/**
 * Domain-blind registry connecting Sovereign Stage (spine) to optional workbench pods.
 * Enforces Law L1 (spine never imports pods directly), Law L4 (safe fallback when pod
 * is disabled/uninstalled), and Law L6 (only 'safe' | 'confirm' action risks accepted).
 */
export class StageRegistry {
  private readonly contributions = new Map<string, StageContribution>();
  private readonly domainIndex = new Map<string, { workbenchId: string; descriptor: StageDomainDescriptor }>();

  register(contribution: StageContribution): this {
    const wbKey = canonicalWbKey(contribution.workbenchId);
    for (const action of contribution.actions) {
      if (!ALLOWED_ACTION_RISKS.has(action.risk)) {
        throw new Error(`Stage action '${action.id}' has disallowed risk '${String((action as any).risk)}'`);
      }
    }
    this.contributions.set(wbKey, { ...contribution, workbenchId: wbKey });
    for (const domain of contribution.domains) {
      this.domainIndex.set(domain.domain, { workbenchId: wbKey, descriptor: domain });
    }
    return this;
  }

  unregister(workbenchId: string): void {
    const wbKey = canonicalWbKey(workbenchId);
    const existing = this.contributions.get(wbKey);
    if (!existing) return;
    for (const domain of existing.domains) {
      this.domainIndex.delete(domain.domain);
    }
    this.contributions.delete(wbKey);
  }

  clear(): void {
    this.contributions.clear();
    this.domainIndex.clear();
  }

  resolveDomain(
    domain?: string,
    enabledWorkbenches?: string[],
  ): { workbenchId: string; descriptor: StageDomainDescriptor } | null {
    if (!domain) return null;
    const entry = this.domainIndex.get(domain);
    if (!entry) return null;
    if (enabledWorkbenches && entry.workbenchId !== 'assistant') {
      const enabledSet = new Set(enabledWorkbenches.map(canonicalWbKey));
      if (!enabledSet.has(entry.workbenchId)) return null;
    }
    return entry;
  }

  resolveActions(
    artifact: StageArtifact,
    enabledWorkbenches?: string[],
  ): Array<{ workbenchId: string; action: StageActionDescriptor; locked: boolean }> {
    const out: Array<{ workbenchId: string; action: StageActionDescriptor; locked: boolean }> = [];
    const enabledSet = enabledWorkbenches
      ? new Set(['assistant', ...enabledWorkbenches.map(canonicalWbKey)])
      : null;

    const ownerKey = canonicalWbKey(
      (artifact.domain ? this.domainIndex.get(artifact.domain)?.workbenchId : undefined) || artifact.workbenchId,
    );

    const contributionsToScan = ownerKey && this.contributions.has(ownerKey)
      ? [this.contributions.get(ownerKey)!]
      : Array.from(this.contributions.values());

    for (const contrib of contributionsToScan) {
      const locked = Boolean(enabledSet && !enabledSet.has(contrib.workbenchId));
      for (const action of contrib.actions) {
        const matches =
          action.appliesTo.includes('*') ||
          (artifact.domain && action.appliesTo.includes(artifact.domain)) ||
          action.appliesTo.includes(artifact.kind);
        if (!matches) continue;
        if (action.visible && !action.visible(artifact)) continue;
        out.push({ workbenchId: contrib.workbenchId, action, locked });
      }
    }
    return out;
  }

  resolvePrimaryActionId(artifact: StageArtifact): string | undefined {
    const ownerKey = canonicalWbKey(
      (artifact.domain ? this.domainIndex.get(artifact.domain)?.workbenchId : undefined) || artifact.workbenchId,
    );
    const contrib = ownerKey ? this.contributions.get(ownerKey) : undefined;
    return contrib?.primaryAction?.(artifact);
  }

  listContributions(): StageContribution[] {
    return Array.from(this.contributions.values());
  }
}

export const stageRegistry = new StageRegistry();
