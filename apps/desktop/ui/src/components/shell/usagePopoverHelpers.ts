import React from 'react';
import { Cpu } from 'lucide-react';
import {
  AntigravityIcon,
  ClaudeIcon,
  GeminiIcon,
  OpenAIIcon,
  ProviderBrandIcon,
} from '@/components/common/AgentIcons';
import type { ConnectedAccount } from '@/types';
export { DISPLAY_MODE_KEY as DISPLAY_KEY } from './statusBarHelpers';

const CopilotBadgeIcon: React.FC<{ className?: string }> = ({ className }) =>
  React.createElement(ProviderBrandIcon, { provider: 'copilot', className });

export function formatTokensCompact(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(2)}M`;
  if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(1)}k`;
  return String(tokens);
}

export function formatResetDuration(reset: string | number | null | undefined): string | null {
  if (!reset) return null;
  try {
    const resetDate =
      typeof reset === 'number'
        ? new Date(reset < 10_000_000_000 ? reset * 1000 : reset)
        : new Date(reset);
    const diffMs = resetDate.getTime() - Date.now();
    if (!Number.isFinite(diffMs) || diffMs <= 0) return 'Resetting soon';
    const mins = Math.floor(diffMs / 60000);
    const hrs = Math.floor(mins / 60);
    const days = Math.floor(hrs / 24);
    if (days > 0) return `${days}d ${hrs % 24}h left`;
    if (hrs > 0) return `${hrs}h ${mins % 60}m left`;
    return `${mins}m left`;
  } catch {
    return null;
  }
}

export function resolveAccountMeta(
  accountId: string,
  connectedAccounts: ConnectedAccount[]
): { providerKey: string; name: string; subtitle: string; icon: React.ElementType } {
  const acc = connectedAccounts.find((a) => a.id === accountId);
  const raw = (acc?.providerId || accountId || '').toLowerCase();
  const cleanEmailOrLabel = acc?.oauthEmail || acc?.accountName || '';

  if (raw.includes('local') || raw.includes('ollama') || raw.includes('lmstudio') || raw.includes('gguf')) {
    return { providerKey: 'local', name: acc?.providerName || 'Local AI', subtitle: cleanEmailOrLabel || 'On-Device Runtime', icon: Cpu };
  }
  if (raw.includes('antigravity')) {
    return {
      providerKey: 'antigravity',
      name: acc?.providerName || 'Antigravity',
      subtitle: cleanEmailOrLabel || 'OAuth Pool',
      icon: AntigravityIcon,
    };
  }
  if (raw.includes('copilot')) {
    return {
      providerKey: 'copilot',
      name: acc?.providerName || 'GitHub Copilot',
      subtitle: cleanEmailOrLabel || 'Copilot Device OAuth',
      icon: CopilotBadgeIcon,
    };
  }
  if (raw.includes('openai') || raw.includes('codex')) {
    return {
      providerKey: 'openai',
      name: acc?.providerName || 'OpenAI',
      subtitle: cleanEmailOrLabel || 'API / Codex',
      icon: OpenAIIcon,
    };
  }
  if (raw.includes('claude') || raw.includes('anthropic')) {
    return {
      providerKey: 'anthropic',
      name: acc?.providerName || 'Anthropic Claude',
      subtitle: cleanEmailOrLabel || 'Claude API / OAuth',
      icon: ClaudeIcon,
    };
  }
  if (raw.includes('gemini') || raw.includes('google')) {
    return {
      providerKey: 'gemini',
      name: acc?.providerName || 'Google Gemini',
      subtitle: cleanEmailOrLabel || 'Gemini API / OAuth',
      icon: GeminiIcon,
    };
  }
  const fallback = accountId.replace(/-[0-9a-f]{8}-[0-9a-f-]{12,}$/i, '').replace(/^p_/, '');
  return {
    providerKey: fallback || 'provider',
    name: acc?.providerName || (fallback ? fallback[0].toUpperCase() + fallback.slice(1) : 'AI Provider'),
    subtitle: cleanEmailOrLabel || 'Connected account',
    icon: OpenAIIcon,
  };
}
