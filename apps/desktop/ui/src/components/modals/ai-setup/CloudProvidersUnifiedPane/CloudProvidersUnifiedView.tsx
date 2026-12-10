import React, { useState, useEffect } from 'react';
import { Key, ShieldCheck } from 'lucide-react';
import { useAppContext } from '@/context/AppContext';
import { daemonClient } from '@/api/daemon_client';
import { ApiKeyProvidersSection } from './ApiKeyProvidersSection';
import { OAuthProvidersSection } from './OAuthProvidersSection';

export interface CloudProvidersUnifiedPaneProps {
  onShowToast?: (msg: string) => void;
  initialSubTab?: 'api_keys' | 'oauth';
}

export const CloudProvidersUnifiedView: React.FC<CloudProvidersUnifiedPaneProps> = ({
  onShowToast,
  initialSubTab = 'api_keys',
}) => {
  const {
    connectedAccounts,
    handleDeleteAccount,
    refreshModels,
  } = useAppContext();

  const [subTab, setSubTab] = useState<'api_keys' | 'oauth'>(initialSubTab);
  const [refreshingId, setRefreshingId] = useState<string | null>(null);

  useEffect(() => {
    if (initialSubTab) {
      setSubTab(initialSubTab);
    }
  }, [initialSubTab]);

  const apiKeyAccounts = connectedAccounts.filter(
    (a) => a.authType !== 'oauth' && a.providerId !== 'lmstudio' && a.providerId !== 'local' && a.providerId !== 'ollama'
  );
  const oauthAccounts = connectedAccounts.filter((a) => a.authType === 'oauth');

  const handleRefreshAccount = async (id: string) => {
    setRefreshingId(id);
    try {
      const oauthAccount = oauthAccounts.find((a) => a.id === id);
      if (oauthAccount && oauthAccount.providerId !== 'copilot') {
        await daemonClient.refreshOAuthToken(id);
      }
      await refreshModels();
      onShowToast?.('Account credentials refreshed.');
    } catch (err: any) {
      onShowToast?.(err?.message || 'Failed to refresh account credentials.');
    } finally {
      setRefreshingId(null);
    }
  };

  const handleDisconnect = async (id: string, name: string) => {
    await handleDeleteAccount(id);
    await refreshModels();
    onShowToast?.(`Disconnected "${name}".`);
  };

  const totalCloudConnected = apiKeyAccounts.length + oauthAccounts.length;

  return (
    <div className="space-y-5 text-fg-editor font-sans">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-fg-editor">Cloud AI</h2>
            <span className="rounded-full border border-border-subtle bg-surface-1 px-2 py-0.5 font-mono text-[10px] text-fg-muted">
              {totalCloudConnected} connected
            </span>
          </div>
          <p className="text-xs text-fg-muted mt-1">
            Connect cloud API keys or sign in with official provider OAuth accounts.
          </p>
        </div>

        <div className="flex items-center rounded-lg border border-border-muted bg-surface-1 p-0.5 text-xs gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setSubTab('api_keys')}
            className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 transition cursor-pointer ${
              subTab === 'api_keys'
                ? 'bg-surface-2 text-fg-editor font-medium shadow-xs'
                : 'text-fg-muted hover:text-fg-editor'
            }`}
          >
            <Key className="size-3" />
            <span>API Keys</span>
            <span className="text-[10px] font-mono text-fg-subtle">{apiKeyAccounts.length}</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('oauth')}
            className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 transition cursor-pointer ${
              subTab === 'oauth'
                ? 'bg-surface-2 text-fg-editor font-medium shadow-xs'
                : 'text-fg-muted hover:text-fg-editor'
            }`}
          >
            <ShieldCheck className="size-3" />
            <span>OAuth</span>
            <span className="text-[10px] font-mono text-fg-subtle">{oauthAccounts.length}</span>
          </button>
        </div>
      </div>

      {/* ── MODE 1: CLOUD API KEYS ── */}
      {subTab === 'api_keys' && (
        <ApiKeyProvidersSection
          apiKeyAccounts={apiKeyAccounts}
          onRefreshAccount={handleRefreshAccount}
          onDisconnect={handleDisconnect}
          refreshingId={refreshingId}
          onShowToast={onShowToast}
        />
      )}

      {/* ── MODE 2: OAUTH SSO ── */}
      {subTab === 'oauth' && (
        <OAuthProvidersSection
          oauthAccounts={oauthAccounts}
          onRefreshAccount={handleRefreshAccount}
          onDisconnect={handleDisconnect}
          refreshingId={refreshingId}
          onShowToast={onShowToast}
        />
      )}
    </div>
  );
};
