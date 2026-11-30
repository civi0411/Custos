import { useMemo } from 'react'
import type { AgentJournalRenderItem } from '@custos-shared/agent-session/journal/agent-session-journal-types'
import type { AgentSessionOptionsResult } from '@custos-shared/agent-session/options/protocol/agent-session-options-result'
import { selectStructuredAgentSessionContextUsage } from '@custos-shared/agent-session/conversation-context/structured-agent-session-context-usage'
import {
  summarizeContextUsage,
  type NativeChatContextUsageSummary
} from '@custos-shared/native-chat/native-chat-context-usage-summary'

/** The chat's context readout, from desktop's rule; an older host's missing answer leaves the loaded window's facts. */
export function useMobileStructuredContextUsage(
  journalItems: readonly AgentJournalRenderItem[],
  support: AgentSessionOptionsResult['contextUsage'],
  journalEpoch: string | null
): NativeChatContextUsageSummary | null {
  return useMemo(() => {
    const usage = selectStructuredAgentSessionContextUsage(journalItems, support, journalEpoch)
    return usage ? summarizeContextUsage(usage) : null
  }, [journalItems, support, journalEpoch])
}
