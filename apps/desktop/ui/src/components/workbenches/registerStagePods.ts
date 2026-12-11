import { stageRegistry } from '@/components/stage/StageRegistry';
import { canonicalWorkbenchId } from './registry';
import { copilotContribution } from './assistant/contribution';
import { engineeringContribution } from './coding/contribution';
import { researchContribution } from './research/contribution';
import { quantContribution } from './quant/contribution';

const registeredStages = new Map<string, Promise<void>>();

/**
 * Lazily registers only active/enabled workbench pods' Sovereign Stage contributions into
 * the domain-blind `stageRegistry`. Disabled pods never trigger `import('./stage')`.
 */
export function registerStagePods(installedWorkbenches: string[] = []): Promise<void> {
  const enabled = new Set(installedWorkbenches.map((id) => canonicalWorkbenchId(id)));
  const activeContribs = [
    copilotContribution,
    engineeringContribution,
    researchContribution,
    quantContribution,
  ].filter((c) => c.builtin || enabled.has(c.canonicalId));

  return Promise.all(
    activeContribs.map((contrib) => {
      const existing = registeredStages.get(contrib.canonicalId);
      if (existing) return existing;
      const promise = (async () => {
        const s = contrib.stage ?? (await contrib.loadStage?.());
        if (s) stageRegistry.register(s);
      })();
      registeredStages.set(contrib.canonicalId, promise);
      return promise;
    }),
  ).then(() => undefined);
}
