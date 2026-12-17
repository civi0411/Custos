import React, { useMemo } from 'react';
import {
  type IntelligenceCallbacks,
  type UiSurfaceEnvelope,
} from '@/architecture/chatIntelligenceRegistry';
import type { AgentActivity } from '@/components/chat/AgentActionCard';
import { buildTurnTimelineModel } from './buildTurnTimelineModel';
import { TurnPreExecutionRail } from './TurnPreExecutionRail';
import { TurnPostVerdictStrip } from './TurnPostVerdictStrip';

export interface IntelligenceTurnViewProps {
  activities?: AgentActivity[];
  uiSurfaces?: UiSurfaceEnvelope[];
  runId?: string;
  runStatus?: string;
  callbacks: IntelligenceCallbacks;
  slot?: 'pre' | 'post' | 'all';
  sessionId?: string;
  turnId?: string;
}

/**
 * Single unified Turn Intelligence Presenter shared across Room 1 (Workspaces)
 * and Room 2 (Boss & Bots). Splits pre-prose execution rail from post-prose
 * surfaces, locked gates, and folded subthreads.
 */
export const IntelligenceTurnView: React.FC<IntelligenceTurnViewProps> = ({
  activities = [],
  uiSurfaces = [],
  runId,
  runStatus,
  callbacks,
  slot = 'all',
  sessionId,
  turnId,
}) => {
  const model = useMemo(
    () => buildTurnTimelineModel(activities, uiSurfaces, runId, runStatus),
    [activities, uiSurfaces, runId, runStatus],
  );

  return (
    <div className="space-y-2 my-1">
      {(slot === 'pre' || slot === 'all') && (
        <TurnPreExecutionRail model={model} activities={activities} callbacks={callbacks} />
      )}
      {(slot === 'post' || slot === 'all') && (
        <TurnPostVerdictStrip model={model} callbacks={callbacks} sessionId={sessionId} turnId={turnId} />
      )}
    </div>
  );
};
