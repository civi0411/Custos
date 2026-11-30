import type { NativeChatMessage } from '@custos-shared/native-chat/native-chat-types'
import { agentMessageTranscriptText } from '@custos-shared/agent-session/view/messages/agent-message-display-text'
import { nativeChatMessageCopyText } from '@custos-shared/native-chat/transcript/messages/native-chat-message-copy-text'

export function mobileNativeChatDisplayCopyText(message: NativeChatMessage): string {
  return message.role === 'user' && message.from
    ? agentMessageTranscriptText(message.blocks, message.from, message.shortened)
    : nativeChatMessageCopyText(message)
}
