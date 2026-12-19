import type { DeepWorkbenchEntry } from '../i18n/types';
import { WORKBENCHES_DEEP_PART1 } from './workbenchesDeepPart1';
import { WORKBENCHES_DEEP_PART2 } from './workbenchesDeepPart2';

export { WORKBENCHES_DEEP_PART1, WORKBENCHES_DEEP_PART2 };

export const DEEP_WORKBENCHES: DeepWorkbenchEntry[] = [
  ...WORKBENCHES_DEEP_PART1,
  ...WORKBENCHES_DEEP_PART2,
];
