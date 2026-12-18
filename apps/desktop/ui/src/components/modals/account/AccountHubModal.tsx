import React, { useCallback, useEffect, useState } from 'react';
import { Coins, Copy, KeyRound, Plus, ShieldCheck, Trash2, UserRound } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import type { GatewayApiKeySummary } from '@/api/gateway_client';
import { useAppContext } from '@/context/AppContext';
import { confirmDialog } from '@/components/common/ConfirmModal';
import { ManagementHubShell } from '../ManagementHubShell';
import { CostQuotasPane } from '../ai-setup/CostQuotasPane';
import { GitHubSetupPane } from '../setup/GitHubSetupPane';

export type AccountTab = 'profile' | 'quotas' | 'keys';

interface AuthorityGrantItem {
  id: string;
  task_id: string;
  grantee: string;
  capability: string;
  granted_at: string;
  expires_at?: string | null;
}

export interface AccountHubModalProps {
  isOpen: boolean;
  embedded?: boolean;
  initialTab?: string;
  onClose: () => void;
  onShowToast: (msg: string) => void;
}

export const AccountHubModal: React.FC<AccountHubModalProps> = ({
  isOpen,
  embedded = false,
  initialTab = 'profile',
  onClose,
  onShowToast,
}) => {
  const { userProfile } = useAppContext();
  const [activeTab, setActiveTab] = useState<AccountTab>('profile');
  const [gwKeys, setGwKeys] = useState<GatewayApiKeySummary[]>([]);
  const [newKeySecret, setNewKeySecret] = useState<string | null>(null);
  const [keyWorkbenches, setKeyWorkbenches] = useState('');
  const [keyModels, setKeyModels] = useState('');
  const [keyBudgetTokens, setKeyBudgetTokens] = useState('');
  const [grants, setGrants] = useState<AuthorityGrantItem[]>([]);
  const [loadingAccess, setLoadingAccess] = useState(false);

  const loadAccess = useCallback(async () => {
    setLoadingAccess(true);
    try {
      const [keys, grantRes] = await Promise.all([
        daemonClient.gateway.listGatewayKeys().catch(() => []),
        daemonClient.listAuthorityGrants().catch(() => ({ grants: [] })),
      ]);
      setGwKeys(keys.filter((k) => !k.revoked_at));
      setGrants(grantRes.grants || []);
    } finally {
      setLoadingAccess(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const raw = (initialTab || 'profile').toLowerCase();
    if (['quotas', 'usage'].includes(raw)) {
      setActiveTab('quotas');
    } else if (['tokens', 'keys', 'grants'].includes(raw)) {
      setActiveTab('keys');
    } else {
      setActiveTab('profile');
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (isOpen && activeTab === 'keys') void loadAccess();
  }, [isOpen, activeTab, loadAccess]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const handleCreateGatewayKey = async () => {
    try {
      const workbenches = keyWorkbenches.split(',').map((s) => s.trim()).filter(Boolean);
      const models = keyModels.split(',').map((s) => s.trim()).filter(Boolean);
      const parsedBudget = Number.parseInt(keyBudgetTokens.trim(), 10);
      const runBudgetTokens = Number.isFinite(parsedBudget) && parsedBudget > 0 ? parsedBudget : null;
      const res = await daemonClient.gateway.createGatewayKey(
        `desktop-${new Date().toLocaleTimeString()}`,
        workbenches,
        { allowedModels: models, runBudgetTokens },
      );
      setNewKeySecret(res.key);
      setGwKeys((prev) => [res.record, ...prev]);
      setKeyWorkbenches('');
      setKeyModels('');
      setKeyBudgetTokens('');
      onShowToast('Created Gateway API key');
    } catch (err: any) {
      onShowToast(err?.message || 'Could not create gateway key');
    }
  };

  const handleRevokeGatewayKey = async (id: string) => {
    const confirmed = await confirmDialog({
      title: 'Revoke Gateway API Key',
      message: 'Revoke this Gateway API key immediately? Any clients using it will stop working.',
      confirmLabel: 'Revoke Key',
      danger: true,
    });
    if (!confirmed) return;
    try {
      await daemonClient.gateway.revokeGatewayKey(id);
      setGwKeys((prev) => prev.filter((k) => k.id !== id));
      onShowToast('Revoked Gateway API key');
    } catch (err: any) {
      onShowToast(err?.message || 'Could not revoke gateway key');
    }
  };

  const handleRevokeGrant = async (id: string) => {
    const confirmed = await confirmDialog({
      title: 'Revoke Capability Grant',
      message: 'Revoke this capability grant immediately?',
      confirmLabel: 'Revoke',
      danger: true,
    });
    if (!confirmed) return;
    try {
      await daemonClient.revokeAuthorityGrant(id);
      setGrants((prev) => prev.filter((g) => g.id !== id));
      onShowToast('Revoked capability grant');
    } catch (err: any) {
      onShowToast(err?.message || 'Could not revoke grant');
    }
  };

  if (!isOpen) return null;

  return (
    <ManagementHubShell
      activeHub="account"
      title="Account & Profile"
      badge={
        userProfile?.isAuthenticated && userProfile.githubUsername ? (
          <span className="rounded-full border border-task-active/35 bg-task-active/10 px-2 py-0.5 font-mono text-[10px] font-medium text-task-active">
            @{userProfile.githubUsername}
          </span>
        ) : undefined
      }
      embedded={embedded}
      closeLabel="Close account"
      onClose={onClose}
      navAriaLabel="Account sections"
      groups={[
        {
          label: 'Account',
          items: [
            { id: 'profile', label: 'Profile & GitHub', icon: UserRound },
            { id: 'quotas', label: 'Usage & Quotas', icon: Coins },
            { id: 'keys', label: 'Access & Grants', icon: KeyRound },
          ],
        },
      ]}
      activeId={activeTab}
      onSelect={(id) => setActiveTab(id as AccountTab)}
    >
      {activeTab === 'profile' && <GitHubSetupPane onShowToast={onShowToast} />}

      {activeTab === 'quotas' && <CostQuotasPane />}

      {activeTab === 'keys' && (
        <div className="space-y-5">
          <div>
            <h2 className="text-sm font-semibold text-fg-editor">Access &amp; Grants</h2>
            <p className="mt-1 text-xs text-fg-muted">
              Manage enforced Gateway API keys and active capability grants issued to agents.
            </p>
          </div>

          <div className="rounded-xl border border-border-muted bg-surface-1 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-fg-editor">Gateway API Keys (`sk-custos`)</div>
                <div className="text-[11px] text-fg-muted">
                  Bearer tokens verified by `/v1` and `/mcp` endpoints ({gwKeys.length} active).
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleCreateGatewayKey()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border-default bg-surface-2 px-3 py-1.5 text-xs font-medium text-fg-editor hover:bg-surface-3 transition cursor-pointer"
              >
                <Plus className="size-3.5" />
                Create key
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                value={keyWorkbenches}
                onChange={(e) => setKeyWorkbenches(e.target.value)}
                placeholder="Workbenches (e.g. coding,research)"
                aria-label="Allowed workbenches"
                className="h-7 rounded-lg border border-border-default bg-canvas px-2.5 text-[11px] text-fg-editor placeholder:text-fg-muted/55"
              />
              <input
                type="text"
                value={keyModels}
                onChange={(e) => setKeyModels(e.target.value)}
                placeholder="Models (blank = all)"
                aria-label="Allowed models"
                className="h-7 rounded-lg border border-border-default bg-canvas px-2.5 text-[11px] text-fg-editor placeholder:text-fg-muted/55"
              />
              <input
                type="number"
                min={1}
                value={keyBudgetTokens}
                onChange={(e) => setKeyBudgetTokens(e.target.value)}
                placeholder="Run token budget (e.g. 50000)"
                aria-label="Run token budget"
                className="h-7 rounded-lg border border-border-default bg-canvas px-2.5 text-[11px] text-fg-editor placeholder:text-fg-muted/55"
              />
            </div>

            {newKeySecret && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-task-active/35 bg-task-active/10 px-3 py-2">
                <code className="truncate font-mono text-[11px] text-task-active select-all">{newKeySecret}</code>
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard?.writeText(newKeySecret);
                    onShowToast('Copied gateway key');
                  }}
                  className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-task-active hover:bg-task-active/15 cursor-pointer shrink-0"
                >
                  <Copy className="size-3" />
                  Copy
                </button>
              </div>
            )}

            {gwKeys.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border-muted bg-canvas/50 p-4 text-center text-xs text-fg-muted">
                {loadingAccess ? 'Loading gateway keys…' : 'No active gateway keys issued yet.'}
              </div>
            ) : (
              <div className="divide-y divide-border-subtle rounded-lg border border-border-muted bg-canvas">
                {gwKeys.map((key) => (
                  <div key={key.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-fg-editor">{key.name}</div>
                      <div className="font-mono text-[10.5px] text-fg-subtle truncate">
                        {key.key_prefix}…
                        {key.allowed_workbenches.length > 0 ? ` · wb:${key.allowed_workbenches.join(',')}` : ''}
                        {key.allowed_models.length > 0 ? ` · model:${key.allowed_models.join(',')}` : ''}
                        {key.run_budget_tokens ? ` · budget:${key.run_budget_tokens}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleRevokeGatewayKey(key.id)}
                      aria-label={`Revoke gateway key ${key.name}`}
                      className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-task-failed hover:bg-task-failed/10 cursor-pointer shrink-0"
                    >
                      <Trash2 className="size-3" />
                      Revoke
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-border-muted bg-surface-1 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold text-fg-editor">
                  <ShieldCheck className="size-3.5 text-fg-muted" />
                  Active Capability Grants
                </div>
                <div className="text-[11px] text-fg-muted">
                  Scoped permissions currently held by tasks or agent personas ({grants.length}).
                </div>
              </div>
            </div>

            {grants.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border-muted bg-canvas/50 p-4 text-center text-xs text-fg-muted">
                {loadingAccess ? 'Loading active grants…' : 'No active capability grants.'}
              </div>
            ) : (
              <div className="divide-y divide-border-subtle rounded-lg border border-border-muted bg-canvas">
                {grants.map((grant) => (
                  <div key={grant.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="font-mono font-medium text-fg-editor">{grant.capability}</span>
                        <span className="text-fg-subtle">→</span>
                        <span className="text-fg-muted">{grant.grantee}</span>
                      </div>
                      <div className="mt-0.5 text-[10.5px] text-fg-subtle">
                        Scope: <span className="font-mono">{grant.task_id}</span>
                        {grant.expires_at ? ` · Expires ${new Date(grant.expires_at).toLocaleString()}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleRevokeGrant(grant.id)}
                      className="rounded px-2 py-1 text-[11px] font-medium text-task-failed hover:bg-task-failed/10 cursor-pointer shrink-0"
                    >
                      Revoke
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </ManagementHubShell>
  );
};
