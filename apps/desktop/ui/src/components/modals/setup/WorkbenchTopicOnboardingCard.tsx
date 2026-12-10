import React, { useState } from 'react';
import { AlertTriangle, Check, Loader2, Lock } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { useAppContext } from '@/context/AppContext';
import type { WorkbenchPackageState } from '@/context/app/types';
import { canonicalWorkbenchId } from '@/components/workbenches/registry';
import { WorkbenchOwlIcon } from '@/components/workbenches/WorkbenchMascotIcon';

type OptionalTopicId = 'coding' | 'research' | 'quant';
type TopicId = 'assistant' | OptionalTopicId;
export type ModularTopicProfileId = 'minimal' | 'developer' | 'full';

interface TopicDefinition {
  id: TopicId;
  label: 'Copilot' | 'Coding' | 'Research' | 'Quant';
  pinned?: boolean;
}

interface TopicProfilePreset {
  id: ModularTopicProfileId;
  title: string;
  subtitle: string;
  activeTopics: OptionalTopicId[];
}

const TOPICS: TopicDefinition[] = [
  { id: 'assistant', label: 'Copilot', pinned: true },
  { id: 'coding', label: 'Coding' },
  { id: 'research', label: 'Research' },
  { id: 'quant', label: 'Quant' },
];

const OPTIONAL_TOPICS: OptionalTopicId[] = ['coding', 'research', 'quant'];

const TOPIC_PROFILES: TopicProfilePreset[] = [
  { id: 'minimal', title: 'Minimal (Copilot Only)', subtitle: 'Base Sovereign Copilot shell; hibernates Coding, Research & Quant', activeTopics: [] },
  { id: 'developer', title: 'Developer (Copilot + Coding)', subtitle: 'Git worktrees, terminal & coding harnesses; hibernates Research & Quant', activeTopics: ['coding'] },
  { id: 'full', title: 'Full Suite (All 4 Topics)', subtitle: 'Activates Copilot, Coding, Research & Quant workbenches', activeTopics: ['coding', 'research', 'quant'] },
];

export interface WorkbenchTopicOnboardingCardProps {
  onShowToast?: (msg: string) => void;
}

export const WorkbenchTopicOnboardingCard: React.FC<WorkbenchTopicOnboardingCardProps> = ({ onShowToast }) => {
  const { workbenchStates, installedWorkbenches, refreshInstalledWorkbenches, activateWorkbench, activeWorkbench, setActiveWorkbench } = useAppContext();
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const installedCanonical = new Set((installedWorkbenches || []).map((id) => canonicalWorkbenchId(id)));
  const getTopicState = (id: TopicId): WorkbenchPackageState =>
    id === 'assistant' ? 'builtin' : workbenchStates?.[id] || (installedCanonical.has(id) ? 'active' : 'not_installed');
  const isTopicActive = (id: TopicId): boolean => {
    const state = getTopicState(id);
    return state === 'builtin' || state === 'active';
  };

  const applyTopicTransition = async (topicId: OptionalTopicId, shouldEnable: boolean): Promise<boolean> => {
    const state = getTopicState(topicId);
    const currentlyActive = state === 'active' || state === 'builtin';
    if (shouldEnable && !currentlyActive) {
      await activateWorkbench(topicId);
      return false;
    }
    if (!shouldEnable && currentlyActive) {
      await daemonClient.disablePackage(topicId);
      return true;
    }
    return false;
  };

  const activeOptional = OPTIONAL_TOPICS.filter((id) => isTopicActive(id));
  const matchedProfileId: ModularTopicProfileId | null =
    activeOptional.length === 0
      ? 'minimal'
      : activeOptional.length === 1 && activeOptional[0] === 'coding'
      ? 'developer'
      : activeOptional.length === OPTIONAL_TOPICS.length
      ? 'full'
      : null;

  const runMutation = async (key: string, fn: () => Promise<string>) => {
    if (busyKey) return;
    setBusyKey(key);
    setError(null);
    try {
      const toast = await fn();
      await refreshInstalledWorkbenches();
      onShowToast?.(toast);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleApplyProfile = (profile: TopicProfilePreset) =>
    runMutation(profile.id, async () => {
      const disabledNow: OptionalTopicId[] = [];
      for (const topicId of OPTIONAL_TOPICS) {
        if (await applyTopicTransition(topicId, profile.activeTopics.includes(topicId))) disabledNow.push(topicId);
      }
      if (disabledNow.includes(canonicalWorkbenchId(activeWorkbench) as OptionalTopicId)) setActiveWorkbench('copilot');
      return `Applied ${profile.title} profile.`;
    });

  const handleToggleTopic = (id: OptionalTopicId, label: string) =>
    runMutation(id, async () => {
      const nextActive = !isTopicActive(id);
      const disabled = await applyTopicTransition(id, nextActive);
      if (disabled && canonicalWorkbenchId(activeWorkbench) === id) setActiveWorkbench('copilot');
      return nextActive ? `Activated ${label} workbench.` : `Hibernated ${label} workbench (0 RAM & 0 Tool Tokens).`;
    });

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-fg-editor">Workbenches</h2>
          <p className="mt-1 text-xs text-fg-muted">
            Enable or hibernate domain workbenches as needed.
          </p>
        </div>
        <span className="shrink-0 rounded-full border border-border-subtle bg-surface-1 px-2.5 py-0.5 font-mono text-[10px] text-fg-muted">
          {1 + activeOptional.length} / 4 active
        </span>
      </div>

      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-lg border border-task-failed/30 bg-task-failed/10 px-3 py-2 text-[11px] text-task-failed">
          <AlertTriangle className="size-3.5 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {TOPIC_PROFILES.map((profile) => {
          const selected = matchedProfileId === profile.id;
          return (
            <button
              key={profile.id}
              type="button"
              disabled={busyKey !== null}
              aria-pressed={selected}
              onClick={() => void handleApplyProfile(profile)}
              className={`flex flex-col items-start gap-1 rounded-lg border p-2.5 text-left transition duration-150 ease-out cursor-pointer disabled:opacity-60 ${
                selected ? 'border-workbench-accent/60 bg-surface-2 text-fg-editor' : 'border-border-muted bg-canvas text-fg-muted hover:bg-surface-2/70 hover:text-fg-editor'
              }`}
            >
              <div className="flex w-full items-center justify-between gap-1.5">
                <span className="truncate text-xs font-semibold text-fg-editor">{profile.title}</span>
                {busyKey === profile.id ? <Loader2 className="size-3.5 shrink-0 animate-spin text-fg-muted" /> : selected ? <Check className="size-3.5 shrink-0 text-task-active" /> : null}
              </div>
              <span className="text-[11px] leading-snug text-fg-muted">{profile.subtitle}</span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        {TOPICS.map((topic) => {
          const state = getTopicState(topic.id);
          const active = isTopicActive(topic.id);
          if (topic.pinned) {
            return (
              <div key={topic.id} title="Base Sovereign Copilot shell stays active" className="inline-flex items-center gap-2 rounded-full border border-border-subtle bg-surface-2/80 px-3 py-1.5 text-xs text-fg-editor">
                <WorkbenchOwlIcon workbench={topic.id} className="size-4 shrink-0" />
                <span className="font-medium">{topic.label}</span>
                <span className="inline-flex items-center gap-1 rounded-full bg-task-active/15 px-1.5 py-0.5 font-mono text-[10px] text-task-active">
                  <Lock className="size-2.5 shrink-0" />
                  Pinned Active
                </span>
              </div>
            );
          }
          return (
            <button
              key={topic.id}
              type="button"
              disabled={busyKey !== null}
              aria-pressed={active}
              onClick={() => void handleToggleTopic(topic.id as OptionalTopicId, topic.label)}
              className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs transition duration-150 ease-out cursor-pointer disabled:opacity-60 ${
                active ? 'border-border-default bg-surface-2 text-fg-editor hover:bg-surface-2/80' : 'border-border-muted bg-canvas text-fg-muted hover:border-border-default hover:text-fg-editor'
              }`}
            >
              {busyKey === topic.id ? <Loader2 className="size-3.5 shrink-0 animate-spin" /> : <WorkbenchOwlIcon workbench={topic.id} className="size-4 shrink-0" />}
              <span className="font-medium">{topic.label}</span>
              {active ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-task-active/15 px-1.5 py-0.5 font-mono text-[10px] text-task-active">
                  <span className="size-1.5 rounded-full bg-task-active shrink-0" />
                  Active
                </span>
              ) : state === 'disabled' ? (
                <span className="rounded-full border border-border-subtle bg-surface-1 px-1.5 py-0.5 font-mono text-[10px] text-fg-muted">
                  Off
                </span>
              ) : state === 'bundled_ready' ? (
                <span className="rounded-full border border-border-subtle bg-surface-1 px-1.5 py-0.5 font-mono text-[10px] text-fg-muted">
                  Ready
                </span>
              ) : (
                <span className="rounded-full border border-border-subtle bg-surface-1 px-1.5 py-0.5 font-mono text-[10px] text-fg-subtle">
                  Not installed
                </span>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
};
