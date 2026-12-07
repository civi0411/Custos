import { NativeSelect } from '@/components/common/NativeSelect';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Coins,
  Compass,
  Database,
  Info,
  Keyboard,
  Monitor,
  Moon,
  Search,
  Shield,
  SlidersHorizontal,
  Sun,
  X,
} from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { useAppContext } from '@/context/AppContext';
import { formatKeyCombo } from '@/lib/utils';
import { CUSTOS_SHORTCUTS } from '@/lib/shortcuts';
import { CostQuotasPane } from '../ai-setup/CostQuotasPane';
import { StorageManagementSection } from './StorageManagementSection';
import {
  AboutSettingsSection,
  GeneralSettingsSection,
  PrivacySettingsSection,
  SettingRow,
} from './SettingsGeneralPrivacyPanes';

export interface SettingsModalProps {
  isOpen: boolean;
  embedded?: boolean;
  onClose: () => void;
  initialTab?: string;
  onShowToast: (msg: string) => void;
}

export type SettingsTab =
  | 'general'
  | 'appearance'
  | 'shortcuts'
  | 'usage'
  | 'storage'
  | 'privacy'
  | 'about';

interface NavItemDef {
  id: SettingsTab;
  label: string;
  icon: React.ElementType;
  keywords: string;
}

const NAV_SECTIONS: Array<{ category: string; items: NavItemDef[] }> = [
  {
    category: 'Preferences',
    items: [
      {
        id: 'general',
        label: 'General',
        icon: SlidersHorizontal,
        keywords: 'workbench startup restore clone folder confirm delete behavior',
      },
      {
        id: 'appearance',
        label: 'Appearance',
        icon: Monitor,
        keywords: 'theme light dark system scale zoom density motion',
      },
      {
        id: 'shortcuts',
        label: 'Keyboard Shortcuts',
        icon: Keyboard,
        keywords: 'hotkeys keybindings cmd ctrl palette split',
      },
    ],
  },
  {
    category: 'Data & Privacy',
    items: [
      {
        id: 'usage',
        label: 'Usage & Limits',
        icon: Coins,
        keywords: 'tokens quota copilot spending models rate',
      },
      {
        id: 'storage',
        label: 'Storage',
        icon: Database,
        keywords: 'sqlite database compact vacuum prune disk cleanup',
      },
      {
        id: 'privacy',
        label: 'Privacy & Access',
        icon: Shield,
        keywords: 'approvals isolation security access keys api token',
      },
      {
        id: 'about',
        label: 'About Custos',
        icon: Info,
        keywords: 'version platform protocol github edition',
      },
    ],
  },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  embedded = false,
  onClose,
  initialTab = 'general',
  onShowToast,
}) => {
  const {
    appearance,
    resolvedTheme,
    updateAppearance,
    uiScale,
    handleSetUiScale,
    openSetup,
    openHelp,
    clientKeys,
    handleGenerateClientKey,
    handleRevokeClientKey,
    userProfile,
  } = useAppContext();

  const [activeTab, setActiveTab] = useState<SettingsTab>('general');
  const [searchQuery, setSearchQuery] = useState('');
  const [daemonSettings, setDaemonSettings] = useState<Record<string, string>>({});
  const [cloneDirDraft, setCloneDirDraft] = useState('~/Projects');
  const [healthInfo, setHealthInfo] = useState<{
    appVersion?: string;
    protocolVersion?: string | number;
    hostPlatform?: string;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const raw = (initialTab || 'general').toLowerCase();
    if (['execution', 'quotas', 'usage'].includes(raw)) {
      setActiveTab('usage');
    } else if (['security', 'privacy', 'keys'].includes(raw)) {
      setActiveTab('privacy');
    } else {
      const allowed: SettingsTab[] = [
        'general',
        'appearance',
        'shortcuts',
        'usage',
        'storage',
        'privacy',
        'about',
      ];
      setActiveTab(allowed.includes(raw as SettingsTab) ? (raw as SettingsTab) : 'general');
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (!isOpen) return;
    daemonClient
      .getSettings()
      .then((s) => {
        setDaemonSettings(s || {});
        setCloneDirDraft(s?.['general.default_clone_dir'] || '~/Projects');
      })
      .catch(() => {});
    daemonClient
      .getHealthInfo()
      .then((h) => setHealthInfo(h))
      .catch(() => {});
  }, [isOpen]);

  const saveSetting = async (key: string, value: string, toastMsg?: string) => {
    setDaemonSettings((prev) => ({ ...prev, [key]: value }));
    try {
      const next = await daemonClient.setSettings({ [key]: value });
      setDaemonSettings(next);
      if (toastMsg) onShowToast(toastMsg);
    } catch (err: any) {
      onShowToast(err?.message || 'Could not save setting');
    }
  };

  const filteredSections = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return NAV_SECTIONS;
    return NAV_SECTIONS.map((sec) => ({
      ...sec,
      items: sec.items.filter(
        (item) =>
          item.label.toLowerCase().includes(q) || item.keywords.toLowerCase().includes(q)
      ),
    })).filter((sec) => sec.items.length > 0);
  }, [searchQuery]);

  const filteredShortcuts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return CUSTOS_SHORTCUTS;
    return CUSTOS_SHORTCUTS.filter(
      (s) => s.label.toLowerCase().includes(q) || s.category.toLowerCase().includes(q)
    );
  }, [searchQuery]);

  if (!isOpen) return null;

  return (
    <div
      role={embedded ? undefined : 'dialog'}
      aria-modal={embedded ? undefined : true}
      className={
        embedded
          ? 'flex h-full min-h-0 flex-col bg-canvas'
          : 'fixed inset-0 z-50 flex items-center justify-center bg-overlay-backdrop p-4 backdrop-blur-xs'
      }
    >
      <div
        className={
          embedded
            ? 'flex h-full min-h-0 w-full flex-col overflow-hidden bg-canvas'
            : 'flex h-[680px] max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[var(--color-border-default)] bg-[var(--color-canvas)] shadow-2xl'
        }
      >
        <header className="flex h-12 shrink-0 items-center justify-between border-b border-[var(--color-border-muted)] bg-[var(--color-surface-1)] px-5">
          <h1 className="text-sm font-semibold text-[var(--color-editor-fg)]">Settings</h1>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => openSetup('overview')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border-muted bg-canvas px-2.5 py-1 text-[11px] font-medium text-fg-muted hover:bg-surface-2 hover:text-fg-editor transition cursor-pointer"
            >
              <Compass className="size-3" />
              Setup &amp; Connections
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close settings"
              className="rounded-md p-1.5 text-[var(--color-fg-muted)] hover:bg-[var(--color-surface-2)] hover:text-[var(--color-editor-fg)] transition cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        <div className="flex min-h-0 flex-1">
          <nav
            aria-label="Settings sections"
            className="w-60 shrink-0 border-r border-[var(--color-border-muted)] bg-[var(--color-surface-1)] p-3 flex flex-col justify-between overflow-y-auto"
          >
            <div className="space-y-4">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-fg-subtle" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    const next = e.target.value;
                    setSearchQuery(next);
                    const q = next.trim().toLowerCase();
                    if (q) {
                      const match = NAV_SECTIONS.flatMap((s) => s.items).find(
                        (item) =>
                          item.label.toLowerCase().includes(q) ||
                          item.keywords.toLowerCase().includes(q)
                      );
                      if (match) setActiveTab(match.id);
                    }
                  }}
                  placeholder="Search settings…"
                  aria-label="Search settings"
                  className="w-full rounded-lg border border-border-muted bg-canvas pl-8 pr-2.5 py-1.5 text-xs text-fg-editor placeholder:text-fg-subtle focus:border-[var(--color-border-focus)] focus:outline-none"
                />
              </div>

              {filteredSections.map((section) => (
                <div key={section.category} className="space-y-1">
                  <div className="px-2.5 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--color-fg-subtle)] font-mono">
                    {section.category}
                  </div>
                  {section.items.map(({ id, label, icon: Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setActiveTab(id)}
                      className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition cursor-pointer ${
                        activeTab === id
                          ? 'bg-[var(--color-surface-2)] text-[var(--color-editor-fg)] font-medium shadow-xs'
                          : 'text-[var(--color-fg-muted)] hover:bg-[var(--color-surface-2)]/60 hover:text-[var(--color-editor-fg)]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{label}</span>
                    </button>
                  ))}
                </div>
              ))}
            </div>

            <div className="mt-4 rounded-xl border border-border-subtle bg-canvas p-3 text-[11px] text-fg-muted space-y-1.5">
              <div className="font-semibold text-fg-editor">Accounts &amp; Integrations</div>
              <p className="leading-4">
                Manage GitHub, AI models, MCP servers, and mobile pairing in Setup.
              </p>
              <button
                type="button"
                onClick={() => openSetup('github')}
                className="text-xs font-medium text-fg-editor underline underline-offset-2 hover:opacity-80 cursor-pointer"
              >
                Open Setup Hub →
              </button>
            </div>
          </nav>

          <div className="min-w-0 flex-1 overflow-y-auto p-6">
            {activeTab === 'general' && (
              <GeneralSettingsSection
                daemonSettings={daemonSettings}
                cloneDirDraft={cloneDirDraft}
                setCloneDirDraft={setCloneDirDraft}
                saveSetting={saveSetting}
              />
            )}

            {activeTab === 'appearance' && (
              <div className="space-y-4">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--color-editor-fg)]">Appearance</h2>
                  <p className="mt-1 text-[11px] text-[var(--color-fg-muted)]">
                    Choose your theme, interface scaling and motion preferences for this device.
                  </p>
                </div>
                <div className="space-y-3">
                  <SettingRow
                    title="Theme"
                    description={`System follows your operating system. Currently using ${resolvedTheme} appearance.`}
                  >
                    <fieldset className="flex gap-2" aria-label="Theme">
                      {([
                        { value: 'light', label: 'Light', icon: Sun },
                        { value: 'dark', label: 'Dark', icon: Moon },
                        { value: 'system', label: 'System', icon: Monitor },
                      ] as const).map(({ value, label, icon: Icon }) => (
                        <label
                          key={value}
                          className={`flex w-20 cursor-pointer flex-col items-center gap-2 rounded-lg border px-3 py-3 transition ${
                            appearance.theme === value
                              ? 'border-accent bg-accent-subtle font-medium'
                              : 'border-[var(--color-border-default)] hover:bg-[var(--color-surface-2)]'
                          }`}
                        >
                          <input
                            className="sr-only"
                            type="radio"
                            name="appearance-theme"
                            aria-label={`${label} theme`}
                            value={value}
                            checked={appearance.theme === value}
                            onChange={() => updateAppearance({ theme: value })}
                          />
                          <Icon className="h-4 w-4" />
                          <span className="text-xs">{label}</span>
                        </label>
                      ))}
                    </fieldset>
                  </SettingRow>

                  <SettingRow title="Interface scale" description="Saved locally for this device display.">
                    <div className="flex items-center gap-2">
                      <input
                        aria-label="Interface scale"
                        type="range"
                        min="70"
                        max="160"
                        step="10"
                        value={uiScale}
                        onChange={(event) => handleSetUiScale(Number(event.target.value))}
                        className="w-32 accent-[var(--color-accent)] cursor-pointer"
                      />
                      <span className="w-10 text-right font-mono text-[11px] text-[var(--color-editor-fg)]">
                        {uiScale}%
                      </span>
                    </div>
                  </SettingRow>

                  <SettingRow
                    title="Density"
                    description="Changes spacing while preserving the same information architecture."
                  >
                    <NativeSelect
                      className="min-w-[148px]"
                      value={appearance.density}
                      onChange={(event) =>
                        updateAppearance({
                          ...appearance,
                          density: event.target.value as 'comfortable' | 'compact',
                        })
                      }
                    >
                      <option value="comfortable">Comfortable</option>
                      <option value="compact">Compact</option>
                    </NativeSelect>
                  </SettingRow>

                  <SettingRow
                    title="Reduce motion"
                    description="Disables nonessential transitions and attention animations."
                  >
                    <input
                      type="checkbox"
                      checked={appearance.reduceMotion}
                      onChange={(event) =>
                        updateAppearance({ ...appearance, reduceMotion: event.target.checked })
                      }
                      className="size-4 accent-[var(--color-accent)] cursor-pointer"
                    />
                  </SettingRow>
                </div>
              </div>
            )}

            {activeTab === 'shortcuts' && (
              <div className="space-y-4">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--color-editor-fg)]">Keyboard Shortcuts</h2>
                  <p className="mt-1 text-[11px] text-[var(--color-fg-muted)]">
                    Fast access shortcuts adapted to your operating system.
                  </p>
                </div>
                <div className="rounded-xl border border-[var(--color-border-muted)] bg-[var(--color-surface-1)] divide-y divide-[var(--color-border-muted)] overflow-hidden">
                  {filteredShortcuts.map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between px-4 py-2.5 hover:bg-[var(--color-surface-2)] transition"
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-[var(--color-editor-fg)]">{s.label}</span>
                        <span className="rounded bg-canvas px-1.5 py-0.5 text-[10px] text-fg-subtle">
                          {s.category}
                        </span>
                      </div>
                      <kbd className="px-2 py-0.5 rounded font-mono text-[10px] bg-[var(--color-canvas)] border border-[var(--color-border-default)] text-[var(--color-editor-fg)] shadow-xs">
                        {formatKeyCombo(s.combo)}
                      </kbd>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeTab === 'usage' && (
              <div className="space-y-4">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--color-editor-fg)]">Usage &amp; Quotas</h2>
                  <p className="mt-1 text-[11px] text-[var(--color-fg-muted)]">
                    Monitor token usage and live provider quota windows across your accounts.
                  </p>
                </div>
                <CostQuotasPane />
              </div>
            )}

            {activeTab === 'storage' && <StorageManagementSection />}

            {activeTab === 'privacy' && (
              <PrivacySettingsSection
                daemonSettings={daemonSettings}
                saveSetting={saveSetting}
                clientKeys={clientKeys}
                onGenerateKey={handleGenerateClientKey}
                onRevokeKey={handleRevokeClientKey}
                onShowToast={onShowToast}
              />
            )}

            {activeTab === 'about' && (
              <AboutSettingsSection
                healthInfo={healthInfo}
                githubUsername={
                  userProfile?.isAuthenticated ? userProfile.githubUsername : undefined
                }
                onOpenGitHubSetup={() => openSetup('github')}
                onOpenHelp={openHelp}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
