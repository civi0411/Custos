import React from 'react';
import {
  chatIntelligenceRegistry,
  type IntelligenceCallbacks,
  type IntelligenceItem,
} from '@/architecture/chatIntelligenceRegistry';
import { SubthreadResolutionStrip } from '@/components/chat/SubthreadResolutionStrip';
import type { TurnTimelineModel } from './buildTurnTimelineModel';

interface TurnPostVerdictStripProps {
  model: TurnTimelineModel;
  callbacks: IntelligenceCallbacks;
  sessionId?: string;
  turnId?: string;
}

export const TurnPostVerdictStrip: React.FC<TurnPostVerdictStripProps> = ({
  model,
  callbacks,
  sessionId,
  turnId,
}) => {
  const { surfaces, gates } = model;
  const renderItem = (item: IntelligenceItem) => (
    <React.Fragment key={item.id}>
      {chatIntelligenceRegistry.resolve(item)?.render({ item, callbacks })}
    </React.Fragment>
  );

  const hasSubthreadSlot = Boolean(sessionId && turnId);
  if (surfaces.length === 0 && gates.length === 0 && !hasSubthreadSlot) return null;

  return (
    <div className="space-y-2 mt-2">
      {surfaces.length > 0 && <div className="space-y-2">{surfaces.map(renderItem)}</div>}
      {gates.length > 0 && <div className="space-y-2">{gates.map(renderItem)}</div>}
      {hasSubthreadSlot && <SubthreadResolutionStrip sessionId={sessionId!} turnId={turnId} />}
    </div>
  );
};
