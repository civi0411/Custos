import { decodeAgentChildWorkViews } from '@custos-shared/agent-status/child-work/agent-status-child-work-view-wire'
import { decodeAgentSubagentsField } from '@custos-shared/agent-status/contracts/agent-status-subagent-snapshot'
import { buildRunningAgentChildRowModels } from '@custos-shared/agent-status/presentation/running-agent-child-rows'
import type { RuntimeWorktreeAgentRow } from '@custos-shared/worktree/catalog/runtime-worktree-contracts'

/** Read the optional catalog fields permissively, including hosts with no child roster. */
export function worktreeAgentChildRows(agent: RuntimeWorktreeAgentRow, live: boolean) {
  return buildRunningAgentChildRowModels(
    {
      children: decodeAgentChildWorkViews(agent.children),
      subagents: decodeAgentSubagentsField(agent.subagents)
    },
    {
      parentEvidenceFresh: agent.subagentObservation === 'live',
      transportObservation: live ? 'live' : 'unverifiable',
      parentObservedAt: agent.updatedAt,
      hostClockOffsetMs: 0
    }
  )
}
