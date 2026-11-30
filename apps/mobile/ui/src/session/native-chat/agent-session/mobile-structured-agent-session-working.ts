import type { StructuredAgentSessionState } from '@custos-shared/agent-session/view/live-read/structured-agent-session-reducer'
import {
  runningStructuredAgentSessionTurnId,
  structuredAgentSessionHostSaysWorking
} from '@custos-shared/agent-session/view/structured-agent-session-live-turn'
import { isStructuredAgentSessionMainAgentWorking } from '@custos-shared/agent-session/view/structured-agent-session-main-agent-working'

export function mobileStructuredAgentSessionWorking(state: StructuredAgentSessionState): boolean {
  return structuredAgentSessionHostSaysWorking(state.working, () =>
    isStructuredAgentSessionMainAgentWorking(
      runningStructuredAgentSessionTurnId(state),
      state.submissions,
      state.fence
    )
  )
}
