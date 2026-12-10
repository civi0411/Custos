import React, { useState } from 'react';
import { NativeSelect } from '@/components/common/NativeSelect';

export const SettingRow: React.FC<{
  title: string;
  description: string;
  children: React.ReactNode;
}> = ({ title, description, children }) => (
  <div className="flex flex-wrap sm:flex-nowrap items-start sm:items-center justify-between gap-3 sm:gap-6 rounded-xl border border-[var(--color-border-muted)] bg-[var(--color-surface-1)] p-4">
    <div className="min-w-0 flex-1">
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
  const savedCloneDir = daemonSettings['general.default_clone_dir'] || '~/Projects';
  const cloneDirDirty = (cloneDirDraft.trim() || '~/Projects') !== savedCloneDir;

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
            aria-label="Default workbench on launch"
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
            aria-label="Restore open workspaces and tabs"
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
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              type="text"
              value={cloneDirDraft}
              onChange={(e) => setCloneDirDraft(e.target.value)}
              aria-label="Default clone directory"
              className="w-40 rounded-lg border border-border-muted bg-canvas px-2.5 py-1.5 font-mono text-[11px] text-fg-editor focus-visible:outline-2 focus-visible:outline-focus-ring focus:border-[var(--color-border-focus)]"
            />
            <button
              type="button"
              disabled={savingCloneDir || !cloneDirDirty}
              onClick={async () => {
                setSavingCloneDir(true);
                await saveSetting(
                  'general.default_clone_dir',
                  cloneDirDraft.trim() || '~/Projects',
                  'Saved default clone directory'
                );
                setSavingCloneDir(false);
              }}
              className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                cloneDirDirty
                  ? 'border-workbench-accent bg-workbench-accent text-on-accent hover:opacity-90'
                  : 'border-border-muted bg-canvas text-fg-muted'
              }`}
            >
              {savingCloneDir ? 'Saving…' : cloneDirDirty ? 'Save' : 'Saved'}
            </button>
          </div>
        </SettingRow>

        <SettingRow
          title="Confirm destructive actions"
          description="Ask before discarding uncommitted Git changes or deleting worktrees."
        >
          <input
            aria-label="Confirm destructive actions"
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
}> = ({ daemonSettings, saveSetting }) => {
  const approvalPolicy = daemonSettings['security.approval_policy'] || 'balanced';
  const strictIsolation = daemonSettings['security.strict_isolation'] !== 'false';

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-sm font-semibold text-[var(--color-editor-fg)]">Privacy &amp; Policy</h2>
        <p className="mt-1 text-[11px] text-[var(--color-fg-muted)]">
          Configure workspace tool confirmations and repository isolation policy.
        </p>
      </div>
      <div className="space-y-3">
        <SettingRow
          title="Tool approval policy"
          description="Enforced by the local daemon: controls when tools require an active grant or user confirmation."
        >
          <NativeSelect
            aria-label="Tool approval policy"
            className="min-w-[220px] sm:min-w-[260px]"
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
            aria-label="Strict workspace isolation"
            type="checkbox"
            checked={strictIsolation}
            onChange={(e) =>
              void saveSetting('security.strict_isolation', String(e.target.checked))
            }
            className="size-4 accent-[var(--color-workbench-accent)] cursor-pointer"
          />
        </SettingRow>
      </div>
    </div>
  );
};

export const AboutSettingsSection: React.FC<{
  healthInfo: { appVersion?: string; protocolVersion?: string | number; hostPlatform?: string } | null;
  onOpenHelp: () => void;
}> = ({ healthInfo, onOpenHelp }) => (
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
    </div>
    <div className="flex items-center gap-2">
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
