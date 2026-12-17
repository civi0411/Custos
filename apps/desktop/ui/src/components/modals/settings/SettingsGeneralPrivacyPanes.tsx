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
  const savedCloneDir = daemonSettings['general.default_clone_dir'] || '~/Projects';
  const cloneDirDirty = (cloneDirDraft.trim() || '~/Projects') !== savedCloneDir;

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-sm font-semibold text-[var(--color-editor-fg)]">General Preferences</h2>
        <p className="mt-1 text-[11px] text-[var(--color-fg-muted)]">
          Workspace defaults saved to your local profile.
        </p>
      </div>
      <div className="space-y-3 pt-1">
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
      </div>
    </div>
  );
};

export const PrivacySettingsSection: React.FC<{
  daemonSettings: Record<string, string>;
  saveSetting: (key: string, value: string, toastMsg?: string) => Promise<void>;
}> = ({ daemonSettings, saveSetting }) => {
  const approvalPolicy = daemonSettings['security.approval_policy'] || 'balanced';

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-sm font-semibold text-[var(--color-editor-fg)]">Privacy &amp; Policy</h2>
        <p className="mt-1 text-[11px] text-[var(--color-fg-muted)]">
          Configure workspace tool confirmations and inspect active kernel isolation.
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
          title="OS Sandbox Isolation"
          description="Enforced fail-closed by the kernel: file reads, patches, and shell execution are confined to the active workspace."
        >
          <span className="inline-flex items-center rounded-full border border-task-done/30 bg-task-done/12 px-2.5 py-1 text-[11px] font-medium text-task-done">
            FailClosed · Enforced
          </span>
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
