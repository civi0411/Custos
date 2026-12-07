import React, { useState } from 'react';
import { Copy } from 'lucide-react';
import { NativeSelect } from '@/components/common/NativeSelect';
import type { ClientApiKey } from '@/types';

export const SettingRow: React.FC<{
  title: string;
  description: string;
  children: React.ReactNode;
}> = ({ title, description, children }) => (
  <div className="flex items-center justify-between gap-6 rounded-xl border border-[var(--color-border-muted)] bg-[var(--color-surface-1)] p-4">
    <div className="min-w-0">
      <div className="text-xs font-semibold text-[var(--color-editor-fg)]">{title}</div>
      <div className="mt-1 text-[11px] leading-5 text-[var(--color-fg-muted)]">{description}</div>
    </div>
    <div className="shrink-0">{children}</div>
  </div>
);

export const GeneralSettingsSection: React.FC<{
  daemonSettings: Record<string, string>;
  cloneDirDraft: string;
  setCloneDirDraft: (v: string) => void;
  saveSetting: (key: string, value: string, toastMsg?: string) => Promise<void>;
}> = ({ daemonSettings, cloneDirDraft, setCloneDirDraft, saveSetting }) => {
  const [savingCloneDir, setSavingCloneDir] = useState(false);
  const defaultWorkbench = daemonSettings['general.default_workbench'] || 'last';
  const restoreWorkspaces = daemonSettings['general.restore_workspaces'] !== 'false';
  const confirmDestructive = daemonSettings['general.confirm_destructive'] !== 'false';

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-sm font-semibold text-[var(--color-editor-fg)]">General Preferences</h2>
        <p className="mt-1 text-[11px] text-[var(--color-fg-muted)]">
          Startup defaults, workspace behavior, and safety confirmations saved to your local profile.
        </p>
      </div>
      <div className="space-y-3 pt-1">
        <SettingRow
          title="Default workbench on launch"
          description="Choose which workspace opens first when starting Custos."
        >
          <NativeSelect
            className="min-w-[140px]"
            value={defaultWorkbench}
            onChange={(e) =>
              void saveSetting('general.default_workbench', e.target.value, 'Saved launch workbench')
            }
          >
            <option value="last">Last active</option>
            <option value="assistant">Copilot</option>
            <option value="engineering">Coding</option>
            <option value="research">Research</option>
            <option value="quant">Quant</option>
          </NativeSelect>
        </SettingRow>

        <SettingRow
          title="Restore open workspaces & tabs"
          description="Reopen your previous layout on startup without automatically resuming agent runs."
        >
          <input
            type="checkbox"
            checked={restoreWorkspaces}
            onChange={(e) =>
              void saveSetting('general.restore_workspaces', String(e.target.checked))
            }
            className="size-4 accent-[var(--color-workbench-accent)] cursor-pointer"
          />
        </SettingRow>

        <SettingRow
          title="Default GitHub clone directory"
          description="Target folder used when cloning repositories from your GitHub account."
        >
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={cloneDirDraft}
              onChange={(e) => setCloneDirDraft(e.target.value)}
              aria-label="Default clone directory"
              className="w-40 rounded-lg border border-border-muted bg-canvas px-2.5 py-1.5 font-mono text-[11px] text-fg-editor focus:border-[var(--color-border-focus)] focus:outline-none"
            />
            <button
              type="button"
              disabled={savingCloneDir}
              onClick={async () => {
                setSavingCloneDir(true);
                await saveSetting(
                  'general.default_clone_dir',
                  cloneDirDraft.trim() || '~/Projects',
                  'Saved default clone directory'
                );
                setSavingCloneDir(false);
              }}
              className="rounded-lg border border-border-muted bg-canvas px-2.5 py-1.5 text-xs font-medium text-fg-editor hover:bg-surface-2 transition cursor-pointer"
            >
              Save
            </button>
          </div>
        </SettingRow>

        <SettingRow
          title="Confirm destructive actions"
          description="Ask before discarding uncommitted Git changes or deleting worktrees."
        >
          <input
            type="checkbox"
            checked={confirmDestructive}
            onChange={(e) =>
              void saveSetting('general.confirm_destructive', String(e.target.checked))
            }
            className="size-4 accent-[var(--color-workbench-accent)] cursor-pointer"
          />
        </SettingRow>
      </div>
    </div>
  );
};

export const PrivacySettingsSection: React.FC<{
  daemonSettings: Record<string, string>;
  saveSetting: (key: string, value: string, toastMsg?: string) => Promise<void>;
  clientKeys: ClientApiKey[];
  onGenerateKey: () => void | Promise<void>;
  onRevokeKey: (id: string) => void | Promise<void>;
  onShowToast: (msg: string) => void;
}> = ({ daemonSettings, saveSetting, clientKeys, onGenerateKey, onRevokeKey, onShowToast }) => {
  const approvalPolicy = daemonSettings['security.approval_policy'] || 'balanced';
  const strictIsolation = daemonSettings['security.strict_isolation'] !== 'false';

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-sm font-semibold text-[var(--color-editor-fg)]">Privacy &amp; Access</h2>
        <p className="mt-1 text-[11px] text-[var(--color-fg-muted)]">
          Configure agent confirmation rules, workspace isolation, and local access keys.
        </p>
      </div>
      <div className="space-y-3">
        <SettingRow
          title="Tool approval policy"
          description="Controls when agents must ask for your confirmation before executing workspace actions."
        >
          <NativeSelect
            className="min-w-[260px]"
            value={approvalPolicy}
            onChange={(e) =>
              void saveSetting('security.approval_policy', e.target.value, 'Updated approval policy')
            }
          >
            <option value="balanced">Balanced (auto-read, ask write)</option>
            <option value="strict">Strict (ask every tool)</option>
            <option value="workspace-write">Workspace write (ask shell/external)</option>
          </NativeSelect>
        </SettingRow>

        <SettingRow
          title="Strict workspace isolation"
          description="Keep file reads, patches, and Git operations confined to the selected repository or worktree."
        >
          <input
            type="checkbox"
            checked={strictIsolation}
            onChange={(e) =>
              void saveSetting('security.strict_isolation', String(e.target.checked))
            }
            className="size-4 accent-[var(--color-workbench-accent)] cursor-pointer"
          />
        </SettingRow>

        <div className="rounded-xl border border-[var(--color-border-muted)] bg-[var(--color-surface-1)] p-4 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-[var(--color-editor-fg)]">Local Access Keys</div>
              <div className="text-[11px] text-[var(--color-fg-muted)]">
                Allow trusted local CLI tools and scripts to connect to your Custos profile.
              </div>
            </div>
            <button
              type="button"
              onClick={() => void onGenerateKey()}
              className="rounded-md border border-[var(--color-border-default)] bg-[var(--color-surface-2)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--color-editor-fg)] hover:bg-[var(--color-surface-3)] transition cursor-pointer"
            >
              Generate key
            </button>
          </div>
          {clientKeys.length > 0 && (
            <div className="space-y-2 pt-1">
              {clientKeys.map((key) => (
                <div
                  key={key.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-[var(--color-border-muted)] bg-[var(--color-canvas)] p-3"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-[var(--color-editor-fg)]">{key.name}</div>
                    <div className="truncate font-mono text-[10px] text-[var(--color-fg-subtle)] select-text">
                      {key.token}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={async () => {
                        await navigator.clipboard?.writeText(key.token);
                        onShowToast('Copied access key');
                      }}
                      className="rounded p-1 text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
                      title="Copy key"
                    >
                      <Copy className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void onRevokeKey(key.id)}
                      className="text-[11px] font-medium text-task-failed hover:underline cursor-pointer"
                    >
                      Revoke
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export const AboutSettingsSection: React.FC<{
  healthInfo: { appVersion?: string; protocolVersion?: string | number; hostPlatform?: string } | null;
  githubUsername?: string;
  onOpenGitHubSetup: () => void;
  onOpenHelp: () => void;
}> = ({ healthInfo, githubUsername, onOpenGitHubSetup, onOpenHelp }) => (
  <div className="max-w-xl space-y-4">
    <div>
      <h2 className="text-sm font-semibold text-[var(--color-editor-fg)]">About Custos</h2>
      <p className="mt-1 text-xs leading-6 text-[var(--color-fg-muted)]">
        Local-first workspace for Copilot, Coding, Research, Quant, and Team collaboration — private on your machine, fast, and under your control.
      </p>
    </div>
    <div className="rounded-xl border border-[var(--color-border-muted)] bg-[var(--color-surface-1)] divide-y divide-border-subtle text-xs">
      <div className="flex items-center justify-between px-4 py-2.5">
        <span className="text-fg-muted">Edition</span>
        <span className="font-medium text-fg-editor">Custos Desktop · Local-first</span>
      </div>
      <div className="flex items-center justify-between px-4 py-2.5">
        <span className="text-fg-muted">Version</span>
        <span className="font-mono text-fg-editor">{healthInfo?.appVersion || '0.1.0'}</span>
      </div>
      <div className="flex items-center justify-between px-4 py-2.5">
        <span className="text-fg-muted">Platform</span>
        <span className="font-mono text-fg-editor">{healthInfo?.hostPlatform || 'local'}</span>
      </div>
      <div className="flex items-center justify-between px-4 py-2.5">
        <span className="text-fg-muted">Linked GitHub Account</span>
        <span className="font-mono text-fg-editor">
          {githubUsername ? `@${githubUsername}` : 'Not linked'}
        </span>
      </div>
    </div>
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={onOpenGitHubSetup}
        className="rounded-lg border border-border-muted bg-surface-1 px-3 py-1.5 text-xs font-medium text-fg-editor hover:bg-surface-2 transition cursor-pointer"
      >
        Manage GitHub &amp; Setup
      </button>
      <button
        type="button"
        onClick={onOpenHelp}
        className="rounded-lg border border-border-muted bg-surface-1 px-3 py-1.5 text-xs font-medium text-fg-editor hover:bg-surface-2 transition cursor-pointer"
      >
        Shortcuts &amp; Help
      </button>
    </div>
  </div>
);
