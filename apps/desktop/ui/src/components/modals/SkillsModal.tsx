import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Sparkles, X, Search, Power } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import type { AgentSkillSummary } from '@/api/gateway_client';
import { buildBossRoomRoute } from '@/architecture/bossNavigation';
import { useAppContext } from '@/context/AppContext';

export interface SkillsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SkillsModal: React.FC<SkillsModalProps> = ({ isOpen, onClose }) => {
  const navigate = useNavigate();
  const { setActiveWorkbench } = useAppContext();
  const [packs, setPacks] = useState<any[]>([]);
  const [templates, setTemplates] = useState<any[]>([]);
  const [agentSkills, setAgentSkills] = useState<AgentSkillSummary[]>([]);
  const [expandedSkillId, setExpandedSkillId] = useState<string | null>(null);
  const [expandedSkillContent, setExpandedSkillContent] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const previousFocus = document.activeElement;
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => {
      dialog?.close();
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    setLoading(true);
    setError(null);
    Promise.allSettled([
      daemonClient.listPacksManifests(),
      daemonClient.personas.listPersonaTemplates(),
      daemonClient.gateway.listAgentSkills(),
    ])
      .then(([pRes, tRes, sRes]) => {
        const errs = [pRes, tRes, sRes]
          .filter((result) => result.status === 'rejected')
          .map((result) => String((result as PromiseRejectedResult).reason));
        setError(errs.length > 0 ? errs.join('; ') : null);
        if (pRes.status === 'fulfilled') setPacks(Array.isArray(pRes.value) ? pRes.value : []);
        if (tRes.status === 'fulfilled') setTemplates(tRes.value?.templates ?? []);
        if (sRes.status === 'fulfilled') setAgentSkills(Array.isArray(sRes.value) ? sRes.value : []);
      })
      .catch((err) => setError(String(err)))
      .finally(() => setLoading(false));
  }, [isOpen]);

  const handleToggleSkill = async (skill: AgentSkillSummary) => {
    const next = !skill.enabled;
    setError(null);
    try {
      await daemonClient.gateway.toggleAgentSkill(skill.id, next);
      setAgentSkills((prev) => prev.map((s) => (s.id === skill.id ? { ...s, enabled: next } : s)));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleInspectSkill = async (skillId: string) => {
    if (expandedSkillId === skillId) {
      setExpandedSkillId(null);
      return;
    }
    setError(null);
    try {
      const res = await daemonClient.gateway.readAgentSkill(skillId);
      setExpandedSkillContent(res.content ?? '');
      setExpandedSkillId(skillId);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  if (!isOpen) return null;

  const q = search.trim().toLowerCase();
  const filteredSkills = agentSkills.filter(
    (s) => !q || s.id.toLowerCase().includes(q) || s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q),
  );
  const entries = [
    ...templates.map((t) => ({
      id: `tpl:${t.id}`,
      name: t.name,
      isTemplate: true,
      kind: `Bot Template · ${t.workbench}`,
      description: t.description ?? t.role ?? '',
    })),
    ...packs.map((p: any) => ({
      id: `pack:${p.id ?? p.name}`,
      packId: String(p.id ?? p.name ?? ''),
      name: p.title ?? p.name ?? p.id,
      isTemplate: false,
      kind: 'Workbench',
      description: p.description ?? '',
    })),
  ].filter(
    (e) =>
      !q ||
      e.name.toLowerCase().includes(q) ||
      e.description.toLowerCase().includes(q) ||
      e.kind.toLowerCase().includes(q)
  );

  return createPortal(
    <dialog
      ref={dialogRef}
      onCancel={onClose}
      onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation(); }}
      aria-label="Workbenches & Bot Templates"
      className="fixed inset-0 m-0 h-screen w-screen max-h-none max-w-none border-0 z-[80] flex items-center justify-center bg-overlay-backdrop backdrop-blur-xs p-4"
      onClick={onClose}
      aria-modal="true"
    >
      <div
        className="flex flex-col w-full max-w-2xl max-h-[82vh] overflow-hidden rounded-2xl border border-border-default bg-surface-1 text-editor-fg shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-center justify-between border-b border-border-subtle px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Sparkles className="size-4 text-research" />
            <h2 className="text-sm font-semibold">Workbenches & Bot Templates</h2>
          </div>
          <button type="button" aria-label="Close skills" onClick={onClose} className="p-1 text-fg-muted hover:text-editor-fg">
            <X className="size-4" />
          </button>
        </header>

        <div className="p-3 border-b border-border-subtle">
          <div className="relative">
            <Search className="size-3.5 text-fg-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              aria-label="Search templates and workbenches"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search templates & workbenches..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-surface-0 border border-border-subtle text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          {loading && <p className="text-xs text-fg-muted text-center py-8">Loading templates &amp; skills...</p>}
          {error && <p className="text-xs text-task-failed text-center py-4">{error}</p>}
          {!loading && filteredSkills.map((skill) => (
            <div key={`skill:${skill.id}`} className="rounded-xl border border-border-subtle bg-surface-0/80 p-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => void handleInspectSkill(skill.id)}
                  className="flex items-center gap-2 min-w-0 text-left cursor-pointer"
                >
                  <span className="font-mono text-[11px] font-semibold text-editor-fg">@{skill.id}</span>
                  <span className="text-xs text-fg-muted truncate">{skill.name}</span>
                  <span className="rounded bg-surface-2/60 px-1.5 py-0.5 text-[10px] text-fg-subtle shrink-0">SKILL.md · {skill.source}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleToggleSkill(skill)}
                  className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium cursor-pointer shrink-0 ${skill.enabled ? 'bg-emerald-500/15 text-emerald-500' : 'bg-surface-2 text-fg-muted'}`}
                >
                  <Power className="size-2.5" />
                  {skill.enabled ? 'Enabled' : 'Disabled'}
                </button>
              </div>
              {skill.description && <p className="text-xs text-fg-muted leading-relaxed">{skill.description}</p>}
              {expandedSkillId === skill.id && expandedSkillContent && (
                <pre className="mt-1.5 max-h-40 overflow-auto rounded bg-canvas p-2 font-mono text-[10.5px] text-fg-muted whitespace-pre-wrap">{expandedSkillContent}</pre>
              )}
            </div>
          ))}
          {!loading &&
            !error &&
            entries.map((entry) => (
              <button
                type="button"
                key={entry.id}
                onClick={() => {
                  onClose();
                  if (entry.isTemplate) {
                    navigate(buildBossRoomRoute({ createNew: true }));
                  } else {
                    const raw = String('packId' in entry ? entry.packId : '').toLowerCase();
                    const target = raw === 'coding' || raw === 'engineering' ? 'engineering' : raw === 'research' ? 'research' : raw === 'quant' ? 'quant' : 'copilot';
                    setActiveWorkbench(target);
                    navigate('/studio');
                  }
                }}
                className="block w-full text-left rounded-xl border border-border-subtle bg-surface-0/60 hover:bg-surface-2/70 p-3.5 transition cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-xs font-semibold text-editor-fg truncate">{entry.name}</span>
                    <span className="rounded bg-surface-2/60 px-1.5 py-0.5 text-[10px] text-fg-subtle shrink-0">{entry.kind}</span>
                  </div>
                  <span className="rounded bg-surface-2/60 px-2 py-0.5 text-[10px] text-fg-muted shrink-0">
                    {entry.isTemplate ? 'Open in Team →' : 'Open Workbench →'}
                  </span>
                </div>
                {entry.description && (
                  <p className="text-xs text-fg-muted mt-1 leading-relaxed">{entry.description}</p>
                )}
              </button>
            ))}
          {!loading && !error && entries.length === 0 && (
            <p className="text-xs text-fg-muted text-center py-8">No templates or workbenches loaded.</p>
          )}
        </div>

        <footer className="flex items-center justify-between border-t border-border-subtle px-5 py-2.5 text-xs text-fg-muted">
          <span>{filteredSkills.length} AgentSkills · {entries.length} entries</span>
        </footer>
      </div>
    </dialog>,
    document.body
  );
};
