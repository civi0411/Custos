import React, { useEffect, useMemo, useState } from 'react';
import {
  Database,
  Info,
  Keyboard,
  Monitor,
  Shield,
  SlidersHorizontal,
} from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { useAppContext } from '@/context/AppContext';
import { formatKeyCombo } from '@/lib/utils';
import { CUSTOS_SHORTCUTS } from '@/lib/shortcuts';
import { ManagementHubShell } from '../ManagementHubShell';
import { StorageManagementSection } from './StorageManagementSection';
import { AppearanceSettingsSection } from './SettingsAppearanceSection';
import {
  AboutSettingsSection,
  GeneralSettingsSection,
  PrivacySettingsSection,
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
  | 'storage'
  | 'privacy'
  | 'about';

interface NavItemDef {
  id: SettingsTab;
  label: string;
  icon: React.ElementType;
  keywords: string;
}

const NAV_SECTIONS: Array<{ label: string; items: NavItemDef[] }> = [
  {
    label: 'Preferences',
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
        keywords: 'theme light dark system palette preset color nordic sage amber tokyo rose scale zoom density motion',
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
    label: 'System & Policy',
    items: [
      {
        id: 'storage',
        label: 'Storage',
        icon: Database,
        keywords: 'sqlite database compact vacuum prune disk cleanup',
      },
      {
        id: 'privacy',
        label: 'Privacy & Policy',
        icon: Shield,
        keywords: 'approvals isolation security policy',
      },
      {
        id: 'about',
        label: 'About Custos',
        icon: Info,
        keywords: 'version platform protocol edition',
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
    openHelp,
  } = useAppContext();

  const [activeTab, setActiveTab] = useState<SettingsTab>('general');
  const [searchQuery, setSearchQuery] = useState('');
  const [daemonSettings, setDaemonSettings] = useState<Record<string, string>>({});
  const [cloneDirDraft, setCloneDirDraft] = useState('~/Projects');
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [healthInfo, setHealthInfo] = useState<{
    appVersion?: string;
    protocolVersion?: string | number;
    hostPlatform?: string;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const raw = (initialTab || 'general').toLowerCase();
    const valid: SettingsTab[] = ['general', 'appearance', 'shortcuts', 'storage', 'privacy', 'about'];
    setActiveTab(valid.includes(raw as SettingsTab) ? (raw as SettingsTab) : 'general');
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    setSettingsError(null);
    daemonClient
      .getSettings()
      .then((res) => {
        setDaemonSettings(res);
        setCloneDirDraft(res['general.default_clone_dir'] || '~/Projects');
      })
      .catch((err: unknown) => {
        setSettingsError(err instanceof Error ? err.message : 'Unable to load saved settings');
      });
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
    <ManagementHubShell
      title="Settings"
      embedded={embedded}
      closeLabel="Close settings"
      onClose={onClose}
      navAriaLabel="Settings sections"
      groups={filteredSections}
      activeId={activeTab}
      onSelect={(id) => setActiveTab(id as SettingsTab)}
      search={{
        value: searchQuery,
        onChange: (next) => {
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
        },
        placeholder: 'Search settings…',
        ariaLabel: 'Search settings',
      }}
    >
      {settingsError && (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-task-blocked/35 bg-task-blocked/10 px-3.5 py-2 text-xs text-task-blocked"
        >
          Profile settings sync unavailable: {settingsError}
        </div>
      )}

      {activeTab === 'general' && (
        <GeneralSettingsSection
          daemonSettings={daemonSettings}
          cloneDirDraft={cloneDirDraft}
          setCloneDirDraft={setCloneDirDraft}
          saveSetting={saveSetting}
        />
      )}

      {activeTab === 'appearance' && (
        <AppearanceSettingsSection
          appearance={appearance}
          resolvedTheme={resolvedTheme}
          uiScale={uiScale}
          updateAppearance={updateAppearance}
          handleSetUiScale={handleSetUiScale}
          onShowToast={onShowToast}
        />
      )}

      {activeTab === 'shortcuts' && (
        <div className="space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-fg-editor">Keyboard Shortcuts</h2>
            <p className="mt-1 text-xs text-fg-muted">
              Fast access shortcuts adapted to your operating system.
            </p>
          </div>
          <div className="rounded-xl border border-border-muted bg-surface-1 divide-y divide-border-muted overflow-hidden">
            {filteredShortcuts.map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between px-4 py-2.5 hover:bg-surface-2 transition"
              >
                <div className="flex items-center gap-2">
                  <span className="text-xs text-fg-editor">{s.label}</span>
                  <span className="rounded bg-canvas px-1.5 py-0.5 text-[10px] text-fg-subtle">
                    {s.category}
                  </span>
                </div>
                <kbd className="px-2 py-0.5 rounded font-mono text-[10px] bg-canvas border border-border-default text-fg-editor shadow-xs">
                  {formatKeyCombo(s.combo)}
                </kbd>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'storage' && <StorageManagementSection />}

      {activeTab === 'privacy' && (
        <PrivacySettingsSection
          daemonSettings={daemonSettings}
          saveSetting={saveSetting}
        />
      )}

      {activeTab === 'about' && (
        <AboutSettingsSection
          healthInfo={healthInfo}
          onOpenHelp={openHelp}
        />
      )}
    </ManagementHubShell>
  );
};
