import React, { useCallback, useEffect, useState } from 'react';
import {
  formatRelativeTime,
  type MobileSessionSummary,
  type MobileWorkbenchId,
  type MobileWorkspace,
} from '@mobile-core/index';
import { useMobileCore } from '../providers/MobileCoreProvider';
import { WorkbenchOwlImage } from '../components/MobileBotAvatar';
import { BottomSearchBar } from '../components/BottomSearchBar';
import { CloseIcon, MoreIcon, TrashIcon } from '../components/MobileIcons';

const WB_FILTERS: Array<{ id: 'all' | MobileWorkbenchId; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'copilot', label: 'Copilot' },
  { id: 'coding', label: 'Coding' },
  { id: 'research', label: 'Research' },
  { id: 'quant', label: 'Quant' },
];

export const SessionsScreen: React.FC<{
  isActive?: boolean;
  workspaces?: MobileWorkspace[];
  onOpenSession: (session: MobileSessionSummary) => void;
  onOpenLauncher: () => void;
}> = ({ isActive = true, workspaces = [], onOpenSession, onOpenLauncher }) => {
  const { core, palette, liveTick, showToast, workbenchStates, isWorkbenchEnabled } = useMobileCore();
  const [loading, setLoading] = useState(true);
  const [sessions, setSessions] = useState<MobileSessionSummary[]>([]);
  const [wbFilter, setWbFilter] = useState<'all' | MobileWorkbenchId>('all');
  const [query, setQuery] = useState('');
  const [actionTarget, setActionTarget] = useState<MobileSessionSummary | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const load = useCallback(async () => {
    try {
      const list = await core.sessions.listSessions();
      setSessions(list);
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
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
      setConfirmDelete(false);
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
      <section style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
        {title && (
          <span className="mob-section-label" style={{ color, paddingLeft: 4 }}>
            {title} ({rows.length})
          </span>
        )}
        <div className="mob-group">
          {rows.slice(0, 25).map((s) => {
            const wb = palette.workbenches[s.workbench];
            const rel = formatRelativeTime(s.updatedAt);
            const ws = workspaces.find((w) => w.id === s.workspaceId);
            return (
              <div key={s.id} className="mob-row-static" style={{ padding: '6px 8px 6px 13px', gap: 6 }}>
                <button
                  type="button"
                  onClick={() => onOpenSession(s)}
                  style={{
                    flex: 1,
                    minWidth: 0,
                    minHeight: 44,
                    textAlign: 'left',
                    border: 0,
                    background: 'transparent',
                    padding: '4px 0',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                  }}
                >
                  <WorkbenchOwlImage workbench={s.workbench} size={28} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 14, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {s.title}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--fg-muted)', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      <span style={{ color: wb.accent, fontWeight: 600 }}>{wb.label}</span>
                      {ws ? ` · ${ws.name}` : ''}
                      {rel ? ` · ${rel}` : ''}
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  aria-label={`Session options for ${s.title}`}
                  onClick={() => {
                    setConfirmDelete(false);
                    setActionTarget(s);
                  }}
                  className="mob-icon-btn"
                >
                  <MoreIcon size={17} />
                </button>
              </div>
            );
          })}
        </div>
      </section>
    );
  };

  return (
    <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div className="mob-content mob-content-float" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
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

        {loading ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="mob-skeleton" style={{ height: 64 }} />
            <div className="mob-skeleton" style={{ height: 64 }} />
            <div className="mob-skeleton" style={{ height: 64 }} />
          </div>
        ) : (
          <>
            {renderSection('Needs You', needsYou, 'var(--task-blocked)')}
            {renderSection('Working', working, 'var(--accent)')}
            {renderSection(needsYou.length > 0 || working.length > 0 ? 'Recent' : null, done, 'var(--fg-muted)')}

            {visible.length === 0 && (
              <div className="mob-group">
                <div className="mob-row-static" style={{ padding: '26px 16px', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 9 }}>
                  <WorkbenchOwlImage workbench={wbFilter === 'all' ? 'copilot' : wbFilter} size={52} />
                  <div style={{ fontSize: 15, fontWeight: 650 }}>
                    {q ? 'No matching sessions' : 'No sessions yet'}
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      <BottomSearchBar
        value={query}
        onChange={setQuery}
        placeholder="Search sessions…"
        primaryLabel="New"
        onPressPrimary={onOpenLauncher}
      />

      {actionTarget && (
        <div
          className="mob-sheet-backdrop"
          onClick={() => {
            setActionTarget(null);
            setConfirmDelete(false);
          }}
        >
          <div className="mob-sheet" onClick={(e) => e.stopPropagation()} style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
            <div className="mob-grabber" />
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ fontSize: 16, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {actionTarget.title}
              </span>
              <button
                type="button"
                aria-label="Close session actions"
                onClick={() => {
                  setActionTarget(null);
                  setConfirmDelete(false);
                }}
                className="mob-icon-btn"
              >
                <CloseIcon size={18} />
              </button>
            </div>

            <div className="mob-section-label">Hand off to Workbench</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              {(['copilot', 'coding', 'research', 'quant'] as const).map((wb) => {
                const enabled = isWorkbenchEnabled(wb);
                const state = workbenchStates[wb];
                return (
                  <button
                    key={wb}
                    type="button"
                    onClick={() => {
                      if (!enabled) {
                        showToast(
                          `${palette.workbenches[wb].label} is ${state === 'disabled' ? 'turned off' : 'not installed'} on host — enable or download it on Custos Desktop`,
                        );
                        return;
                      }
                      void handleHandoff(actionTarget, wb);
                    }}
                    className="mob-btn"
                    style={{
                      justifyContent: 'flex-start',
                      minHeight: 44,
                      background: 'var(--surface-1)',
                      opacity: enabled ? 1 : 0.55,
                    }}
                  >
                    <WorkbenchOwlImage workbench={wb} size={22} />
                    <span>{palette.workbenches[wb].label}</span>
                    {!enabled && (
                      <span style={{ fontSize: 10, color: 'var(--fg-muted)', marginLeft: 'auto' }}>
                        {state === 'disabled' ? 'Off' : 'Not installed'}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={async () => {
                if (!confirmDelete) {
                  setConfirmDelete(true);
                  return;
                }
                await core.sessions.deleteSession(actionTarget.id);
                setActionTarget(null);
                setConfirmDelete(false);
                showToast('Session deleted');
                await load();
              }}
              className="mob-btn mob-btn-danger"
              style={{ width: '100%', minHeight: 44 }}
            >
              <TrashIcon size={15} />
              <span>{confirmDelete ? 'Tap Again to Confirm Delete' : 'Delete Session'}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
