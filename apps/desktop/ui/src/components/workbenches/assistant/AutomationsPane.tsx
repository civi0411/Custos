import React, { useCallback, useEffect, useState } from 'react';
import { Clock, Play, Plus, Pause, RefreshCw, Bot, Webhook, Archive } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { useAppContext } from '@/context/AppContext';
import type { HeadlessAutomationJob, HeadlessTrigger } from '@/types/domain';
import { WorkbenchPane, WorkbenchEmptyState, WorkbenchError } from '@/components/common/WorkbenchPane';
import { ArtifactAgentBar } from '@/components/common/ArtifactAgentBar';
import { HumanAgentGuide, useAgentSurfaceSync } from '@/components/common/HumanAgentGuide';

export function validateAutomationSchedule(
  kind: 'manual' | 'cron' | 'interval' | 'webhook',
  value: string
): string | null {
  if (kind === 'manual') return 'manual';
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (kind === 'cron') {
    const fields = trimmed.split(/\s+/);
    if (fields.length !== 5) return null;
    return trimmed;
  }
  if (kind === 'interval') {
    const secs = Number(trimmed);
    return Number.isInteger(secs) && secs >= 10 ? String(secs) : null;
  }
  return /^\/?[A-Za-z0-9._-]+$/.test(trimmed) ? trimmed : null;
}

const LEGACY_CALENDAR_KEY = 'custos.copilot.calendar.roster';

export interface AutomationsPaneProps {
  onShowToast?: (msg: string) => void;
  onAskAgent?: (draft: string) => void;
}

export const AutomationsPane: React.FC<AutomationsPaneProps> = ({ onShowToast, onAskAgent }) => {
  const { activeWorkspaceId } = useAppContext();
  const [jobs, setJobs] = useState<HeadlessAutomationJob[]>([]);
  const [personas, setPersonas] = useState<Array<{ id: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [personasError, setPersonasError] = useState<string | null>(null);
  const [busyJobId, setBusyJobId] = useState<string | null>(null);
  const [expandedAgentJobId, setExpandedAgentJobId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  const [name, setName] = useState('');
  const [prompt, setPrompt] = useState('');
  const [targetPersona, setTargetPersona] = useState<string>('copilot');
  const [triggerKind, setTriggerKind] = useState<'cron' | 'interval' | 'manual' | 'webhook'>('cron');
  const [triggerValue, setTriggerValue] = useState('0 9 * * 1-5');
  const [creating, setCreating] = useState(false);

  const [hasLegacyCalendar, setHasLegacyCalendar] = useState(() => {
    try {
      const raw = window.localStorage.getItem(LEGACY_CALENDAR_KEY);
      return Boolean(raw && raw !== '[]');
    } catch {
      return false;
    }
  });

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [jobsResult, personasResult] = await Promise.allSettled([
        daemonClient.listHeadlessJobs(),
        daemonClient.personas.listPersonas(),
      ]);
      if (jobsResult.status === 'rejected') throw jobsResult.reason;
      setJobs(Array.isArray(jobsResult.value) ? jobsResult.value : []);
      if (personasResult.status === 'fulfilled') {
        setPersonas(personasResult.value.personas ?? []);
        setPersonasError(null);
      } else {
        setPersonasError(String(personasResult.reason));
      }
      setError(null);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const unsub = daemonClient.subscribeGlobalEvents((ev) => {
      if (
        ev.type === 'automation_job_dispatched' ||
        ev.type === 'persona_item_updated' ||
        (ev.type === 'domain_data_updated' && ev.workbench_id === 'assistant')
      ) {
        void refresh();
      }
    });
    return () => unsub();
  }, [refresh]);
  useAgentSurfaceSync(() => {
    void refresh();
  });

  const handleMigrateLegacyCalendar = async () => {
    try {
      const raw = window.localStorage.getItem(LEGACY_CALENDAR_KEY);
      if (!raw) {
        setHasLegacyCalendar(false);
        return;
      }
      const parsed = JSON.parse(raw);
      const lines = Array.isArray(parsed)
        ? parsed.map((item: any) => `- **${item.name}** (${item.endpoint || ''}) — ${item.roleOrTime || ''}`)
        : [raw];
      await daemonClient.saveNote({
        title: 'Migrated Calendar Milestones',
        content: `# Migrated Copilot Calendar\n\n${lines.join('\n')}`,
        tags: ['migrated', 'calendar'],
      });
      window.localStorage.removeItem(LEGACY_CALENDAR_KEY);
      setHasLegacyCalendar(false);
      onShowToast?.('Exported legacy calendar items to Notes.');
    } catch (err) {
      onShowToast?.(`Migration failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const valid = validateAutomationSchedule(triggerKind, triggerValue);
    if (!name.trim() || !prompt.trim() || !valid) {
      onShowToast?.('Provide a name, instruction, and valid schedule (5-field cron, webhook slug, or manual).');
      return;
    }
    setCreating(true);
    try {
      const trigger: HeadlessTrigger =
        triggerKind === 'cron'
          ? { type: 'cron', schedule: valid }
          : triggerKind === 'interval'
          ? { type: 'interval', interval_secs: Number(valid) }
          : triggerKind === 'webhook'
          ? { type: 'webhook', endpoint: valid }
          : { type: 'manual' };
      const target_type =
        targetPersona === 'copilot' ? 'local_process' : `persona:${targetPersona}`;
      await daemonClient.createHeadlessJob({
        name: name.trim(),
        spec: {
          workspace_id: activeWorkspaceId || undefined,
          target_type,
          command_or_script: prompt.trim(),
        },
        trigger,
      });
      setName('');
      setPrompt('');
      setShowCreate(false);
      onShowToast?.('Automation created and scheduled.');
      await refresh();
    } catch (err) {
      onShowToast?.(`Failed to create automation: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setCreating(false);
    }
  };

  const handleToggle = async (job: HeadlessAutomationJob) => {
    setBusyJobId(job.id);
    const enable = job.status === 'cancelled';
    try {
      await daemonClient.toggleHeadlessJob(job.id, enable);
      onShowToast?.(enable ? `Enabled "${job.name}"` : `Paused "${job.name}"`);
      await refresh();
    } catch (err) {
      onShowToast?.(`Toggle failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyJobId(null);
    }
  };

  const handleRunNow = async (job: HeadlessAutomationJob) => {
    setBusyJobId(job.id);
    try {
      await daemonClient.runHeadlessJob(job.id);
      onShowToast?.(`Dispatched "${job.name}"`);
      await refresh();
    } catch (err) {
      onShowToast?.(`Run failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyJobId(null);
    }
  };

  return (
    <WorkbenchPane
      toolbar={
        <>
          <span className="wb-meta">{jobs.length} scheduled automations</span>
          <span className="wb-toolbar-spacer" />
          <button
            type="button"
            className="canvas-open-button"
            onClick={() => setShowCreate((v) => !v)}
          >
            <Plus size={12} />
            New Automation
          </button>
          <button
            type="button"
            className="wb-icon-button"
            title="Refresh"
            aria-label="Refresh automations"
            onClick={() => void refresh()}
          >
            <RefreshCw size={14} />
          </button>
        </>
      }
    >
      <WorkbenchError message={error} onRetry={() => void refresh()} />

      {hasLegacyCalendar && (
        <div className="mx-4 mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-task-blocked/30 bg-task-blocked/10 px-3 py-2 text-xs">
          <div className="flex items-center gap-2 text-fg-editor">
            <Archive className="size-3.5 text-task-blocked shrink-0" />
            <span>Legacy local-only Calendar entries detected in browser storage.</span>
          </div>
          <button
            type="button"
            onClick={() => void handleMigrateLegacyCalendar()}
            className="rounded border border-border-subtle bg-surface-1 px-2.5 py-1 text-[11px] font-medium text-fg-editor hover:bg-surface-2 cursor-pointer"
          >
            Export to Note
          </button>
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {showCreate && (
          <form
            onSubmit={(e) => void handleCreate(e)}
            className="max-w-3xl rounded-xl border border-border-default bg-surface-1 p-4 space-y-3 text-xs"
          >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="text-fg-muted">Automation Name</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Morning Workspace Digest"
                required
                className="mt-1 w-full rounded border border-border-subtle bg-surface-2 px-2.5 py-1.5 text-fg-editor"
              />
            </label>
            <label className="block">
              <span className="text-fg-muted">Runner Target</span>
              <select
                value={targetPersona}
                onChange={(e) => setTargetPersona(e.target.value)}
                className="mt-1 w-full rounded border border-border-subtle bg-surface-2 px-2.5 py-1.5 text-fg-editor"
              >
                <option value="copilot">Personal Task Runner</option>
                {personas.map((p) => (
                  <option key={p.id} value={p.id}>
                    Bot: @{p.id} ({p.name})
                  </option>
                ))}
              </select>
              {personasError && <span className="mt-1 block text-[10px] text-task-blocked" role="alert">Bot targets could not be loaded: {personasError}</span>}
            </label>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <label className="w-full sm:w-48 block">
              <span className="text-fg-muted">Trigger</span>
              <select
                value={triggerKind}
                onChange={(e) => {
                  const next = e.target.value as 'cron' | 'interval' | 'manual' | 'webhook';
                  setTriggerKind(next);
                  if (next === 'cron') setTriggerValue('0 9 * * 1-5');
                  else if (next === 'interval') setTriggerValue('300');
                  else if (next === 'webhook') setTriggerValue('hook-1');
                  else setTriggerValue('manual');
                }}
                className="mt-1 w-full rounded border border-border-subtle bg-surface-2 px-2.5 py-1.5 text-fg-editor"
              >
                <option value="cron">Cron Schedule</option>
                <option value="interval">Interval (seconds)</option>
                <option value="manual">Manual Trigger</option>
                <option value="webhook">Webhook (/v1/webhooks/:id)</option>
              </select>
            </label>
            <label className="flex-1 min-w-0 block">
              <span className="text-fg-muted">
                {triggerKind === 'cron'
                  ? '5-Field Cron Expression'
                  : triggerKind === 'interval'
                  ? 'Repeat Every (seconds, min 10)'
                  : triggerKind === 'webhook'
                  ? 'Webhook Identifier'
                  : 'Trigger Mode'}
              </span>
              <input
                value={triggerKind === 'manual' ? 'manual' : triggerValue}
                disabled={triggerKind === 'manual'}
                onChange={(e) => setTriggerValue(e.target.value)}
                placeholder={triggerKind === 'cron' ? '*/15 * * * *' : triggerKind === 'interval' ? '300' : 'daily-brief'}
                className="mt-1 w-full rounded border border-border-subtle bg-surface-2 px-2.5 py-1.5 font-mono text-fg-editor disabled:opacity-50"
              />
            </label>
          </div>

          <label className="block">
            <span className="text-fg-muted">Task Prompt / Command</span>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={3}
              required
              placeholder="Summarize recent workspace git commits and draft a status brief..."
              className="mt-1 w-full rounded border border-border-subtle bg-surface-2 px-2.5 py-1.5 text-fg-editor"
            />
          </label>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="rounded border border-border-subtle px-3 py-1.5 text-fg-muted hover:text-fg-editor"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="inline-flex items-center gap-1.5 rounded-md bg-workbench-accent px-3 py-1.5 text-xs font-semibold text-on-accent hover:opacity-90 disabled:opacity-50 transition"
            >
              {creating ? 'Scheduling…' : 'Save Automation'}
            </button>
          </div>
          </form>
        )}

        {loading && jobs.length === 0 ? (
          <WorkbenchEmptyState title="Loading automations…" busy />
        ) : jobs.length === 0 ? (
          <HumanAgentGuide
            stage="Copilot · Background Routines"
            title="Scheduled & Webhook Automations"
            summary="Run recurring briefings, repo checks, or webhook-triggered routines headlessly via the background daemon."
            humanRole="Schedule a 5-field cron expression, interval, or local webhook endpoint, and Pause/Resume or 'Run Now' anytime."
            agentRole="Copilot or your chosen Bot Persona executes on schedule in the background and posts completion alerts to Activity & Notifications."
            askAgentLabel="Ask Agent to Design Schedule"
            askAgentPrompt="Help me design a weekday morning briefing automation and suggest the exact cron schedule and instruction."
            onAskAgent={onAskAgent}
            primaryAction={
              !showCreate ? (
                <button type="button" onClick={() => setShowCreate(true)} className="canvas-open-button">
                  <Plus size={12} />
                  <span>New Automation</span>
                </button>
              ) : undefined
            }
          />
        ) : (
          jobs.map((job) => {
            const isPaused = job.status === 'cancelled';
            const target = job.spec.target_type ?? job.spec.targetType ?? 'local_process';
            const triggerLabel =
              job.trigger.type === 'cron'
                ? `cron: ${job.trigger.schedule}`
                : job.trigger.type === 'interval'
                ? `every ${job.trigger.interval_secs}s`
                : job.trigger.type === 'webhook'
                ? `webhook: /v1/webhooks/${job.id}`
                : job.trigger.type;
            return (
              <div
                key={job.id}
                className="rounded-xl border border-border-subtle bg-surface-1 p-3.5 space-y-2"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      {job.trigger.type === 'webhook' ? (
                        <Webhook className="size-3.5 text-research shrink-0" />
                      ) : (
                        <Clock className="size-3.5 text-workbench-accent shrink-0" />
                      )}
                      <span className="text-xs font-semibold text-fg-editor truncate">{job.name}</span>
                      <span className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] text-fg-muted">
                        {job.status}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[10.5px] font-mono text-fg-subtle">
                      <span>{triggerLabel}</span>
                      <span>·</span>
                      <span className="inline-flex items-center gap-1">
                        <Bot className="size-3" />
                        {target}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={busyJobId === job.id}
                      onClick={() => void handleToggle(job)}
                      className="rounded border border-border-subtle px-2 py-1 text-[11px] text-fg-editor hover:bg-surface-2 disabled:opacity-40 cursor-pointer flex items-center gap-1"
                    >
                      {isPaused ? <Play size={11} /> : <Pause size={11} />}
                      {isPaused ? 'Resume' : 'Pause'}
                    </button>
                    <button
                      type="button"
                      disabled={busyJobId === job.id}
                      onClick={() => void handleRunNow(job)}
                      className="canvas-open-button"
                    >
                      <Play size={11} />
                      Run Now
                    </button>
                  </div>
                </div>
                <p className="text-xs text-fg-muted line-clamp-2 font-mono">
                  {job.spec.command_or_script ?? job.spec.commandOrScript}
                </p>
                {onAskAgent && (
                  <div className="pt-1 border-t border-border-subtle/50 space-y-2">
                    <button
                      type="button"
                      aria-expanded={expandedAgentJobId === job.id}
                      onClick={() => setExpandedAgentJobId(expandedAgentJobId === job.id ? null : job.id)}
                      className="text-[11px] font-medium text-fg-muted hover:text-fg-editor transition cursor-pointer"
                    >
                      {expandedAgentJobId === job.id ? 'Hide Agent Tuning' : 'Agent Grant & Prompt Tuning…'}
                    </button>
                    {expandedAgentJobId === job.id && (
                      <ArtifactAgentBar
                        title="Automation Tuning"
                        sourceTabId="automations"
                        workspaceId={activeWorkspaceId}
                        onAskAgent={onAskAgent}
                        onShowToast={onShowToast}
                        jobActions={[
                          {
                            jobId: 'assistant__reminder_automation',
                            label: 'Review Grant & Safety',
                            lens: 'assistant',
                            getInputs: () => ({
                              cron_schedule: triggerLabel,
                              target_action: job.name,
                              max_runs: 10,
                            }),
                          },
                        ]}
                        steerActions={[
                          {
                            id: `tune-${job.id}`,
                            label: 'Tune Schedule / Prompt',
                            prompt: `Inspect and optimize recurring automation "${job.name}" (job_id: ${job.id}, trigger: ${triggerLabel}). Current prompt:\n\`\`\`\n${job.spec.command_or_script ?? job.spec.commandOrScript ?? ''}\n\`\`\`\nUse \`automation_schedule_job\` with \`job_id: "${job.id}"\` if updating it.`,
                          },
                        ]}
                      />
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </WorkbenchPane>
  );
};
