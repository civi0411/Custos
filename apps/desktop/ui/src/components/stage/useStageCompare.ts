import { useCallback, useRef, useState } from 'react';
import type { ArtifactRef, StageArtifact } from '@/types/stage';
import { hydratePersistedStageArtifact } from './stageShelfHelpers';

export interface StageCompareState {
  compareRef: ArtifactRef | null;
  compareArtifact: StageArtifact | null;
  compareLoading: boolean;
  compareError: string | null;
  openCompare: (target: ArtifactRef | StageArtifact) => Promise<void>;
  closeCompare: () => void;
}

export function useStageCompare(_scope: {
  activeWorkbench: string;
  activeWorkspaceId?: string;
}): StageCompareState {
  const [compareRef, setCompareRef] = useState<ArtifactRef | null>(null);
  const [compareArtifact, setCompareArtifact] = useState<StageArtifact | null>(null);
  const [compareLoading, setCompareLoading] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);
  const genRef = useRef(0);

  const openCompare = useCallback(
    async (target: ArtifactRef | StageArtifact) => {
      const gen = ++genRef.current;
      const isArtifact = 'content' in target && 'title' in target;
      if (isArtifact) {
        setCompareRef({ source: 'version', id: target.artifactId, version: target.version });
        setCompareArtifact(target);
        setCompareError(null);
        setCompareLoading(false);
        return;
      }
      setCompareRef(target);
      setCompareLoading(true);
      setCompareError(null);
      try {
        const res = await hydratePersistedStageArtifact(target.id, target.version);
        if (gen !== genRef.current) return;
        setCompareArtifact(res.item);
      } catch (err) {
        if (gen !== genRef.current) return;
        setCompareArtifact(null);
        setCompareError(err instanceof Error ? err.message : String(err));
      } finally {
        if (gen === genRef.current) setCompareLoading(false);
      }
    },
    [],
  );

  const closeCompare = useCallback(() => {
    genRef.current++;
    setCompareRef(null);
    setCompareArtifact(null);
    setCompareLoading(false);
    setCompareError(null);
  }, []);

  return { compareRef, compareArtifact, compareLoading, compareError, openCompare, closeCompare };
}
