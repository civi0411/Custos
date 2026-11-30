import { agentJournalSubmissionKey } from '@custos-shared/agent-session/journal/agent-session-journal-item-key'
import { mobileAgentSessionWriteNoticeText } from '../agent-session/agent-session-write-notice-copy'
import type { Translate } from '../../../i18n/mobile-i18n'
import { agentSessionVisibleFailureFacts } from '@custos-shared/agent-session/failures/agent-session-visible-failures'
import type { NativeChatTurnJournal } from '@custos-shared/native-chat/transcript/turns/native-chat-turn-membership'
import { dispatchWasWithdrawn } from '@custos-shared/agent-session/requests/structured-agent-session-dispatch-rejection'
import { structuredAgentSessionRecordedRejectionParts } from '@custos-shared/agent-session/failures/structured-agent-session-rejection-words'
import { tuiAgentDisplayName } from '@custos-shared/agent-launch/catalog/tui-agent-display-names'

const NO_NOTICES: ReadonlyMap<string, string> = new Map()

// Share the empty result during streaming; Stop withdrawals are not send failures.
export function mobileNativeChatUnsentNotices(
  journal: NativeChatTurnJournal | null,
  agent: string | null | undefined,
  t: Translate
): ReadonlyMap<string, string> {
  const rejected = (journal?.submissions ?? []).filter(
    (submission) => submission.dispatchState === 'rejected' && !dispatchWasWithdrawn(submission)
  )
  if (!journal || rejected.length === 0) {
    return NO_NOTICES
  }
  const startFailures = agentSessionVisibleFailureFacts(journal.items)
  const agentName = agent ? (tuiAgentDisplayName(agent) ?? agent) : undefined
  return new Map(
    rejected.map((submission) => [
      agentJournalSubmissionKey(submission.clientMessageId),
      mobileAgentSessionWriteNoticeText(
        structuredAgentSessionRecordedRejectionParts(submission, { agentName }, startFailures),
        t
      )
    ])
  )
}
