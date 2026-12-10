const conversationDrafts = new Map<string, string>();

export function readConversationDraft(sessionId: string): string {
  return conversationDrafts.get(sessionId) || '';
}

export function writeConversationDraft(sessionId: string, text: string): void {
  if (!sessionId) return;
  if (text) conversationDrafts.set(sessionId, text);
  else conversationDrafts.delete(sessionId);
  window.dispatchEvent(new Event('custos:composer-updated'));
}

export function appendConversationDraft(sessionId: string, text: string): void {
  if (!sessionId || !text) return;
  const previous = readConversationDraft(sessionId);
  writeConversationDraft(sessionId, previous ? `${previous}\n\n${text}` : text);
}

export function clearAcceptedConversationDraft(
  sessionId: string,
  submitted: string,
  accepted: boolean,
): boolean {
  if (!accepted || readConversationDraft(sessionId) !== submitted) return false;
  writeConversationDraft(sessionId, '');
  return true;
}

export const subscribeComposer = (listener: () => void) => {
  window.addEventListener('custos:composer-updated', listener);
  return () => window.removeEventListener('custos:composer-updated', listener);
};
