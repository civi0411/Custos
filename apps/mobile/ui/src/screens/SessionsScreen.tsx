import React, { useCallback, useEffect, useState } from 'react';
import {
  formatRelativeTime,
  type MobileSessionSummary,
  type MobileWorkbenchId,
} from '@mobile-core/index';
import { useMobileCore } from '../providers/MobileCoreProvider';
import { WorkbenchOwlImage } from '../components/MobileBotAvatar';
import { BottomSearchBar } from '../components/BottomSearchBar';
import { CloseIcon, TrashIcon } from '../components/MobileIcons';

const WB_FILTERS: Array<{ id: 'all' | MobileWorkbenchId; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'copilot', label: 'Copilot' },
  { id: 'coding', label: 'Coding' },
  { id: 'research', label: 'Research' },
  { id: 'quant', label: 'Quant' },
];

export const SessionsScreen: React.FC<{
  isActive?: boolean;
  onOpenSession: (session: MobileSessionSummary) => void;
  onLaunchNewSession: (wb: MobileWorkbenchId) => void;
}> = ({ isActive = true, onOpenSession, onLaunchNewSession }) => {
  const { core, palette, liveTick, showToast } = useMobileCore();
  const [sessions, setSessions] = useState<MobileSessionSummary[]>([]);
  const [wbFilter, setWbFilter] = useState<'all' | MobileWorkbenchId>('all');
  const [query, setQuery] = useState('');
  const [actionTarget, setActionTarget] = useState<MobileSessionSummary | null>(null);

  const load = useCallback(async () => {
    try {
      const list = await core.sessions.listSessions();
      setSessions(list);
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e));
    }
  }, [core.sessions, showToast]);

  useEffect(() => {
    if (!isActive || (typeof document !== 'undefined' && document.hidden)) return;
    void load();
  }, [isActive, load, liveTick]);

  const q = query.trim().toLowerCase();
  const visible = sessions.filter((s) => {
    if (wbFilter !== 'all' && s.workbench !== wbFilter) return false;
    if (q && !s.title.toLowerCase().includes(q) && !s.workbench.includes(q)) return false;
    return true;
  });

  const needsYou = visible.filter((s) => s.urgency === 'needs_you');
  const working = visible.filter((s) => s.urgency === 'working');
  const done = visible.filter((s) => s.urgency === 'done');

  const handleHandoff = async (source: MobileSessionSummary, targetWb: MobileWorkbenchId) => {
    try {
      const msgs = await core.sessions.loadMessages(source.id).catch(() => []);
      const lastTurn = msgs.slice(-2).map((m) => `${m.author}: ${m.text}`).join('\n').slice(0, 600);
      const newId = await core.sessions.createSession(targetWb, source.taskId);
      if (lastTurn) {
        await core.sessions.seedHandoffContext(newId, lastTurn).catch(() => {});
      }
      setActionTarget(null);
      onOpenSession({
        id: newId,
        title: `Handoff: ${source.title}`.slice(0, 48),
        workbench: targetWb,
        workspaceId: source.workspaceId,
        taskId: source.taskId,
        urgency: 'done',
        preview: lastTurn ? 'Seeded with prior context' : 'Ready',
      });
      showToast(`Handed off to ${palette.workbenches[targetWb].label}`);
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e));
    }
  };

  const renderSection = (title: string | null, rows: MobileSessionSummary[], color: string) => {
    if (rows.length === 0) return null;
    return (
      <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {title && (
          <div style={{ fontSize: 11.5, fontWeight: 700, color, textTransform: 'uppercase', letterSpacing: 0.6 }}>
            {title} ({rows.length})
          </div>
        )}
        {rows.slice(0, 25).map((s) => {
          const wb = palette.workbenches[s.workbench];
          const rel = formatRelativeTime(s.updatedAt);
          return (
            <div
              key={s.id}
              className="mob-card"
              style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px' }}
            >
              <button
                type="button"
                onClick={() => onOpenSession(s)}
                style={{ flex: 1, minWidth: 0, textAlign: 'left', border: 0, background: 'transparent', padding: 0, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 10 }}
              >
                <WorkbenchOwlImage workbench={s.workbench} size={30} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 14, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {s.title}
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--fg-muted)', marginTop: 2 }}>
                    <span style={{ color: wb.accent, fontWeight: 600 }}>{wb.label}</span>
                    {s.preview ? ` · ${s.preview}` : ''}
                    {rel ? ` · ${rel}` : ''}
                  </div>
                </div>
              </button>
              <button
                type="button"
                aria-label={`Session options for ${s.title}`}
                onClick={() => setActionTarget(s)}
                className="mob-btn"
                style={{ minHeight: 36, width: 36, padding: 0, fontSize: 14 }}
              >
                ⋯
              </button>
            </div>
          );
        })}
      </section>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div className="mob-content" style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
        <h1 style={{ margin: 0, fontSize: 20, fontWeight: 750, letterSpacing: -0.35 }}>Sessions</h1>

        {/* Workbench Filter Chips */}
        <div className="mob-scroll-x">
          {WB_FILTERS.map((f) => {
            const active = wbFilter === f.id;
            const accent = f.id === 'all' ? palette.accent : palette.workbenches[f.id].accent;
            const softBg = f.id === 'all' ? palette.accentSoft : palette.workbenches[f.id].softBg;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setWbFilter(f.id)}
                className="mob-pill"
                style={{
                  borderColor: active ? accent : 'var(--border-subtle)',
                  background: active ? softBg : 'var(--surface-1)',
                  color: active ? accent : 'var(--fg-subtle)',
                  fontWeight: active ? 650 : 500,
                }}
              >
                {f.id !== 'all' && <WorkbenchOwlImage workbench={f.id} size={15} />}
                <span>{f.label}</span>
              </button>
            );
          })}
        </div>

        {renderSection('Needs You', needsYou, 'var(--task-blocked)')}
        {renderSection('Working', working, 'var(--accent)')}
        {renderSection(needsYou.length > 0 || working.length > 0 ? 'Recent' : null, done, 'var(--fg-muted)')}

        {visible.length === 0 && (
          <div className="mob-card" style={{ padding: '26px 16px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 9 }}>
            <WorkbenchOwlImage workbench={wbFilter === 'all' ? 'copilot' : wbFilter} size={56} />
            <div style={{ fontSize: 15, fontWeight: 650 }}>
              {q ? 'No matching sessions' : 'No sessions yet'}
            </div>
          </div>
        )}
      </div>

      {/* Thumb-Zone Bottom Search + [+ Chat] */}
      <BottomSearchBar
        value={query}
        onChange={setQuery}
        placeholder="Search sessions…"
        primaryLabel="Chat"
        onPressPrimary={() => onLaunchNewSession(wbFilter === 'all' ? 'copilot' : wbFilter)}
      />

      {/* Session Handoff & Actions Sheet */}
      {actionTarget && (
        <div className="mob-sheet-backdrop" onClick={() => setActionTarget(null)}>
          <div className="mob-sheet" onClick={(e) => e.stopPropagation()} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 15.5, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {actionTarget.title}
              </span>
              <button type="button" onClick={() => setActionTarget(null)} className="mob-btn" style={{ minHeight: 32, width: 32, padding: 0 }}>
                <CloseIcon size={15} />
              </button>
            </div>

            <div style={{ fontSize: 11.5, fontWeight: 650, color: 'var(--fg-muted)', textTransform: 'uppercase' }}>
              Hand off to Workbench
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              {(['copilot', 'coding', 'research', 'quant'] as const).map((wb) => (
                <button
                  key={wb}
                  type="button"
                  onClick={() => void handleHandoff(actionTarget, wb)}
                  className="mob-card"
                  style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px' }}
                >
                  <WorkbenchOwlImage workbench={wb} size={22} />
                  <span style={{ fontSize: 13, fontWeight: 650 }}>{palette.workbenches[wb].label}</span>
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={async () => {
                await core.sessions.deleteSession(actionTarget.id);
                setActionTarget(null);
                showToast('Session deleted');
                await load();
              }}
              className="mob-btn mob-btn-danger"
              style={{ width: '100%', minHeight: 40 }}
            >
              <TrashIcon size={15} /> Delete Session
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
