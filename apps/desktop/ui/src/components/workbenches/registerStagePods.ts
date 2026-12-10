import { stageRegistry } from '@/components/stage/StageRegistry';
import { copilotContribution } from './assistant/contribution';
import { engineeringContribution } from './coding/contribution';
import { researchContribution } from './research/contribution';
import { quantContribution } from './quant/contribution';

let registeredPromise: Promise<void> | null = null;

/**
 * Registers all workbench pods' optional Sovereign Stage contributions into the domain-blind
 * `stageRegistry`. Keeping registration here preserves Law L1 (components/stage never imports pods).
 */
export function registerStagePods(): Promise<void> {
  if (registeredPromise) return registeredPromise;
  registeredPromise = Promise.all(
    [copilotContribution, engineeringContribution, researchContribution, quantContribution].map(
      async (contrib) => {
        const s = contrib.stage ?? (await contrib.loadStage?.());
        if (s) stageRegistry.register(s);
      },
    ),
  ).then(() => undefined);
  return registeredPromise;
}
