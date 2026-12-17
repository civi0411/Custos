import React, { useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Plus, RefreshCw, Sparkles, Terminal } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import type { AgentSkillSummary } from '@/api/gateway_client';
import { useAppContext } from '@/context/AppContext';
import type { CapabilityDescriptor } from '@/types/domain';

export const SkillsManagerSection: React.FC<{ onShowToast: (msg: string) => void }> = ({ onShowToast }) => {
  const { activeWorkspace } = useAppContext();
  const workspaceRoot = activeWorkspace?.path;
  const [skills, setSkills] = useState<AgentSkillSummary[]>([]);
  const [capabilities, setCapabilities] = useState<CapabilityDescriptor[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCaps, setShowCaps] = useState(false);
  const [creating, setCreating] = useState(false);
  const [skillId, setSkillId] = useState('');
  const [skillBody, setSkillBody] = useState('---\nname: My Skill\ndescription: Short purpose\n---\n\n');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [sk, caps] = await Promise.all([
        daemonClient.gateway.listAgentSkills(workspaceRoot).catch(() => [] as AgentSkillSummary[]),
        daemonClient.listCapabilities().catch(() => [] as CapabilityDescriptor[]),
      ]);
      setSkills(sk);
      setCapabilities(caps);
    } finally {
      setLoading(false);
    }
  }, [workspaceRoot]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleToggle = async (s: AgentSkillSummary) => {
    const next = !s.enabled;
    setSkills((prev) => prev.map((x) => (x.id === s.id ? { ...x, enabled: next } : x)));
    try {
      await daemonClient.gateway.toggleAgentSkill(s.id, next);
      onShowToast(`${next ? 'Enabled' : 'Disabled'} /${s.id}`);
    } catch (err) {
      setSkills((prev) => prev.map((x) => (x.id === s.id ? { ...x, enabled: !next } : x)));
      onShowToast(err instanceof Error ? err.message : 'Failed to toggle skill');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanId = skillId.trim().toLowerCase().replace(/[^a-z0-9-]/g, '-');
    if (!cleanId || !skillBody.trim()) return;
    setSaving(true);
    try {
      await daemonClient.gateway.saveAgentSkill(cleanId, skillBody);
      onShowToast(`Saved skill /${cleanId}`);
      setCreating(false);
      setSkillId('');
      await load();
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Failed to save skill');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3 pt-2 border-t border-border-subtle">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-semibold text-fg-editor flex items-center gap-1.5">
            <Sparkles className="size-3.5 text-workbench-accent" />
            <span>Prompt Skills (SKILL.md)</span>
          </h3>
          <p className="mt-0.5 text-[11px] text-fg-muted">
            Invoke any enabled skill in chat with <code className="font-mono">/skill-id</code>.
            {workspaceRoot ? ` Includes workspace skills in ${activeWorkspace?.name || 'repo'}.` : ''}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void load()}
            className="rounded-lg border border-border-muted bg-surface-1 p-1.5 text-fg-muted hover:text-fg-editor hover:bg-surface-2 cursor-pointer"
            title="Refresh skills"
          >
            <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setCreating((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg border border-border-muted bg-surface-1 px-2.5 py-1 text-xs font-medium text-fg-editor hover:bg-surface-2 cursor-pointer"
          >
            <Plus className="size-3.5" />
            <span>{creating ? 'Cancel' : 'New Skill'}</span>
          </button>
        </div>
      </div>

      {creating && (
        <form onSubmit={(e) => void handleSave(e)} className="rounded-xl border border-border-muted bg-surface-1 p-3 space-y-2">
          <input
            type="text"
            value={skillId}
            onChange={(e) => setSkillId(e.target.value)}
            placeholder="skill-id (lowercase, hyphens)"
            className="w-full rounded-lg border border-border-subtle bg-canvas px-2.5 py-1.5 font-mono text-xs text-fg-editor"
            required
          />
          <textarea
            value={skillBody}
            onChange={(e) => setSkillBody(e.target.value)}
            rows={5}
            className="w-full rounded-lg border border-border-subtle bg-canvas px-2.5 py-1.5 font-mono text-xs text-fg-editor"
            required
          />
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-workbench-accent px-3 py-1 text-xs font-medium text-on-accent hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              {saving ? 'Saving…' : 'Save SKILL.md'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="text-xs text-fg-muted py-3">Loading skills…</div>
      ) : skills.length === 0 ? (
        <div className="rounded-xl border border-border-subtle bg-surface-1 p-3 text-xs text-fg-muted">
          No SKILL.md files found in <code className="font-mono">~/.custos/skills</code>
          {workspaceRoot ? ' or this workspace.' : '.'}
        </div>
      ) : (
        <div className="space-y-1.5">
          {skills.map((s) => (
            <div key={s.id} className="flex items-center justify-between gap-3 rounded-xl border border-border-subtle bg-surface-1 px-3 py-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs font-medium text-fg-editor">
                  <span className="truncate">{s.name}</span>
                  <code className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] text-fg-muted">/{s.id}</code>
                  <span className="text-[10px] text-fg-subtle">{s.source}</span>
                </div>
                {s.description && <div className="mt-0.5 text-[11px] text-fg-muted truncate">{s.description}</div>}
              </div>
              <input
                type="checkbox"
                checked={s.enabled}
                onChange={() => void handleToggle(s)}
                aria-label={`Toggle skill ${s.id}`}
                className="size-4 accent-[var(--color-workbench-accent)] cursor-pointer shrink-0"
              />
            </div>
          ))}
        </div>
      )}

      <div className="pt-1">
        <button
          type="button"
          onClick={() => setShowCaps((v) => !v)}
          className="inline-flex items-center gap-1.5 text-[11px] text-fg-muted hover:text-fg-editor cursor-pointer"
        >
          {showCaps ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
          <Terminal className="size-3" />
          <span>Runtime Capabilities ({capabilities.length})</span>
        </button>
        {showCaps && (
          <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {capabilities.map((c) => (
              <div key={c.id} className="flex items-center justify-between gap-2 rounded-lg border border-border-subtle bg-surface-1 px-2.5 py-1.5 text-[11px]">
                <span className="truncate font-mono text-fg-editor">{c.id}</span>
                <span className={c.status?.type === 'available' ? 'text-task-done' : 'text-fg-subtle'}>{c.status?.type ?? 'unknown'}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
