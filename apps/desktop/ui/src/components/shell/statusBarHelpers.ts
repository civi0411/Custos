export type StatusBarItemId = 'usage' | 'tokens' | 'awake' | 'ports' | 'resources';

export const ITEMS_STORAGE_KEY = 'custos.statusbar.items.v2';
export const DISPLAY_MODE_KEY = 'custos.usage.display.v1';

export function readSavedItems(fallback: StatusBarItemId[]): StatusBarItemId[] {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(ITEMS_STORAGE_KEY) || '');
    if (Array.isArray(parsed)) return parsed as StatusBarItemId[];
  } catch {}
  return fallback;
}

export function formatShortTokens(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M`;
  return tokens >= 1_000 ? `${(tokens / 1_000).toFixed(1)}k` : String(tokens);
}

export function inferProviderKey(accountId: string): string {
  const lower = accountId.toLowerCase();
  if (lower.includes('local') || lower.includes('ollama') || lower.includes('lmstudio') || lower.includes('gguf') || lower.includes('native:')) return 'local';
  if (lower.includes('antigravity')) return 'antigravity';
  if (lower.includes('copilot') || lower.includes('github')) return 'copilot';
  if (lower.includes('claude') || lower.includes('anthropic')) return 'anthropic';
  if (lower.includes('openai') || lower.includes('codex')) return 'openai';
  if (lower.includes('gemini') || lower.includes('google')) return 'gemini';
  if (lower.includes('deepseek')) return 'deepseek';
  if (lower.includes('kimi') || lower.includes('moonshot')) return 'kimi';
  return lower.includes('minimax') ? 'minimax' : 'openai';
}
