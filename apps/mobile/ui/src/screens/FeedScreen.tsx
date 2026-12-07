import React, { useCallback, useEffect, useState } from 'react';
import type {
  MobilePersona,
  MobileSessionSummary,
  MobileTask,
  MobileWorkbenchId,
  MobileWorkspace,
  TriageSnapshot,
} from '@mobile-core/index';
import { useMobileCore } from '../providers/MobileCoreProvider';
import { MobileBotAvatar, WorkbenchOwlImage } from '../components/MobileBotAvatar';
import {
  CheckIcon,
  ChevronRightIcon,
  CloseIcon,
  GitBranchIcon,
  PinIcon,
  PlusIcon,
} from '../components/MobileIcons';

function formatTaskStatus(raw: string): string {
  const s = raw.toLowerCase();
  if (s === 'in_progress' || s === 'running' || s === 'active') return 'In Progress';
  if (s === 'blocked' || s === 'needs_review') return 'Needs Review';
  if (s === 'failed') return 'Needs Retry';
  if (s === 'completed' || s === 'succeeded' || s === 'done') return 'Done';
  if (s === 'cancelled') return 'Stopped';
  return '';
}

export const FeedScreen: React.FC<{
  isActive?: boolean;
  onOpenWorkspace: (ws: MobileWorkspace) => void;
  onOpenSession: (session: MobileSessionSummary) => void;
  onLaunchNewSession: (wb: MobileWorkbenchId) => void;
  onJumpTab: (tab: 'team' | 'sessions' | 'work' | 'ops') => void;
  onUrgentCountChange: (count: number) => void;
}> = ({
  isActive = true,
  onOpenWorkspace,
  onOpenSession,
  onLaunchNewSession,
  onJumpTab,
  onUrgentCountChange,
}) => {
  const { core, palette, liveTick, showToast } = useMobileCore();
  const [triage, setTriage] = useState<TriageSnapshot | null>(null);
  const [personas, setPersonas] = useState<MobilePersona[]>([]);
  const [sessions, setSessions] = useState<MobileSessionSummary[]>([]);
  const [workspaces, setWorkspaces] = useState<MobileWorkspace[]>([]);
  const [tasks, setTasks] = useState<MobileTask[]>([]);
  const [fabSheetOpen, setFabSheetOpen] = useState(false);

  const loadFeed = useCallback(async () => {
    const [tr, pe, se, ws, tk] = await Promise.all([
      core.triage.loadSnapshot().catch(() => null),
      core.team.listPersonas().catch(() => []),
      core.sessions.listSessions().catch(() => []),
      core.work.listWorkspaces().catch(() => []),
      core.work.listTasks().catch(() => []),
    ]);
    if (tr) {
      setTriage(tr);
      onUrgentCountChange(tr.pendingTotal);
    }
    setPersonas(pe);
    setSessions(se);
    setWorkspaces(ws);
    setTasks(tk);
  }, [core.sessions, core.team, core.triage, core.work, onUrgentCountChange]);

  useEffect(() => {
    if (!isActive || (typeof document !== 'undefined' && document.hidden)) return;
    void loadFeed();
  }, [isActive, loadFeed, liveTick]);

  const boss = personas.find((p) => p.roleTier === 'boss' || p.id === 'boss');
  const topBots = personas.filter((p) => p.id !== boss?.id).slice(0, 3);
  const topSessions = sessions.slice(0, 4);
  const topWorkspaces = workspaces.slice(0, 5);
  const openTasks = tasks.filter((t) => !['completed', 'succeeded', 'done', 'cancelled'].includes(t.status.toLowerCase())).slice(0, 3);

  return (
    <div style={{ position: 'relative', height: '100%', display: 'flex', flexDirection: 'column' }}>
      <div className="mob-content" style={{ paddingBottom: 78, display: 'flex', flexDirection: 'column', gap: 16 }}>
        {/* Header */}
        <h1 style={{ margin: 0, fontSize: 20, fontWeight: 750, letterSpacing: -0.35 }}>Feed</h1>

        {/* 1. Urgent Needs-You Strip (Inline 1-Tap Resolution!) */}
        {triage && triage.pendingTotal > 0 && (
          <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--task-blocked)', textTransform: 'uppercase', letterSpacing: 0.6 }}>
                Needs You ({triage.pendingTotal})
              </span>
              <button type="button" onClick={() => onJumpTab('ops')} className="mob-pill" style={{ fontSize: 11 }}>
                All Triage
              </button>
            </div>

            {triage.permissions.slice(0, 2).map((perm) => (
              <div key={perm.requestId} className="mob-card" style={{ borderColor: 'rgba(245,184,76,0.45)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: 13.5, fontWeight: 650 }}>Allow {perm.toolName}?</div>
                {perm.commandPreview && <pre className="mob-pre mob-mono">{perm.commandPreview}</pre>}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await core.triage.resolvePermission(perm.requestId, true);
                        showToast('Allowed');
                        await loadFeed();
                      } catch (err) {
                        showToast(err instanceof Error ? err.message : String(err));
                      }
                    }}
                    className="mob-btn mob-btn-primary"
                  >
                    <CheckIcon size={14} /> Allow
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await core.triage.resolvePermission(perm.requestId, false);
                        showToast('Denied');
                        await loadFeed();
                      } catch (err) {
                        showToast(err instanceof Error ? err.message : String(err));
                      }
                    }}
                    className="mob-btn mob-btn-danger"
                  >
                    Deny
                  </button>
                </div>
              </div>
            ))}

            {triage.personaItems
              .filter((i) => i.bucket === 'needs_you')
              .slice(0, 2)
              .map((item) => (
                <div key={item.id} className="mob-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                    <MobileBotAvatar botId={item.personaId} isBoss={item.personaId === 'boss'} size={30} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 650 }}>{item.title}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--fg-muted)' }}>{item.personaName}</div>
                    </div>
                  </div>
                  {(item.questionPrompt || item.body) && (
                    <div style={{ fontSize: 12.5, color: 'var(--fg-subtle)' }}>
                      {item.questionPrompt || item.body}
                    </div>
                  )}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {(item.options.length > 0
                      ? item.options
                      : [{ id: 'approve', label: 'Approve' }, { id: 'skip', label: 'Skip' }]
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={async () => {
                          try {
                            const idLower = opt.id.trim().toLowerCase();
                            const decision = [
                              'approve',
                              'skip',
                              'dismiss',
                              'accept',
                              'reject',
                              'start',
                            ].includes(idLower)
                              ? idLower
                              : 'answer';
                            await core.triage.resolvePersonaItem(
                              item.id,
                              decision,
                              decision === 'answer'
                                ? [opt.id]
                                : item.options.length > 0
                                  ? [opt.id]
                                  : undefined,
                            );
                            showToast(`Sent "${opt.label}"`);
                            await loadFeed();
                          } catch (err) {
                            showToast(err instanceof Error ? err.message : String(err));
                          }
                        }}
                        className="mob-btn"
                        style={{ minHeight: 33, fontSize: 12.5 }}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
          </section>
        )}

        {/* 2. Boss & Specialist Team Strip */}
        <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 11.5, fontWeight: 650, color: 'var(--fg-muted)', textTransform: 'uppercase', letterSpacing: 0.6 }}>
              Boss &amp; Team
            </span>
            <button type="button" onClick={() => onJumpTab('team')} style={{ border: 0, background: 'transparent', color: 'var(--accent)', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
              See all
            </button>
          </div>

          {boss && (
            <button
              type="button"
              onClick={() => onJumpTab('team')}
              className="mob-card"
              style={{
                width: '100%',
                textAlign: 'left',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 11,
                borderColor: 'rgba(245, 193, 86, 0.38)',
                background: 'linear-gradient(135deg, var(--surface-1), var(--surface-2))',
              }}
            >
              <MobileBotAvatar botId={boss.id} isBoss remoteAvatar={boss.avatar} size={44} />
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 15, fontWeight: 700 }}>{boss.name}</div>
                <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {boss.roleTitle}
                </div>
              </div>
              <ChevronRightIcon size={17} color="var(--fg-muted)" />
            </button>
          )}

          {topBots.length > 0 && (
            <div className="mob-scroll-x">
              {topBots.map((bot) => {
                const wb = palette.workbenches[bot.workbench];
                return (
                  <button
                    key={bot.id}
                    type="button"
                    onClick={() => onJumpTab('team')}
                    className="mob-card"
                    style={{ minWidth: 165, textAlign: 'left', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 9, padding: '9px 11px', flexShrink: 0 }}
                  >
                    <MobileBotAvatar botId={bot.id} remoteAvatar={bot.avatar} size={32} />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 12.5, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 105 }}>
                        {bot.name}
                      </div>
                      <div style={{ fontSize: 11, color: wb.accent, fontWeight: 600 }}>{wb.label}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* 3. Workspaces & Branches (Tap -> Full Spatial Workspace Stage!) */}
        {topWorkspaces.length > 0 && (
          <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 11.5, fontWeight: 650, color: 'var(--fg-muted)', textTransform: 'uppercase', letterSpacing: 0.6 }}>
                Workspaces
              </span>
              <button type="button" onClick={() => onJumpTab('work')} style={{ border: 0, background: 'transparent', color: 'var(--accent)', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
                See all
              </button>
            </div>
            {topWorkspaces.map((ws) => (
              <button
                key={ws.id}
                type="button"
                onClick={() => onOpenWorkspace(ws)}
                className="mob-card"
                style={{ width: '100%', textAlign: 'left', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '10px 13px' }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 14, fontWeight: 650 }}>
                    {ws.isPinned && <PinIcon size={12} color="var(--wb-quant)" />}
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ws.name}</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginTop: 2, fontSize: 11.5, color: 'var(--fg-muted)' }}>
                    <GitBranchIcon size={12} color="var(--accent)" />
                    <span className="mob-mono">{ws.branch}</span>
                  </div>
                </div>
                <ChevronRightIcon size={17} color="var(--fg-muted)" />
              </button>
            ))}
          </section>
        )}

        {/* 4. Recent & Live Sessions */}
        {topSessions.length > 0 && (
          <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 11.5, fontWeight: 650, color: 'var(--fg-muted)', textTransform: 'uppercase', letterSpacing: 0.6 }}>
                Recent Sessions
              </span>
              <button type="button" onClick={() => onJumpTab('sessions')} style={{ border: 0, background: 'transparent', color: 'var(--accent)', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
                See all
              </button>
            </div>
            {topSessions.map((s) => {
              const wb = palette.workbenches[s.workbench];
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onOpenSession(s)}
                  className="mob-card"
                  style={{ width: '100%', textAlign: 'left', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px' }}
                >
                  <WorkbenchOwlImage workbench={s.workbench} size={28} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {s.title}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--fg-muted)' }}>
                      <span style={{ color: wb.accent, fontWeight: 600 }}>{wb.label}</span>
                      {s.preview ? ` · ${s.preview}` : ''}
                    </div>
                  </div>
                  <ChevronRightIcon size={16} color="var(--fg-muted)" />
                </button>
              );
            })}
          </section>
        )}

        {/* 5. Open Tasks Digest */}
        {openTasks.length > 0 && (
          <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 11.5, fontWeight: 650, color: 'var(--fg-muted)', textTransform: 'uppercase', letterSpacing: 0.6 }}>
                Active Tasks
              </span>
              <button type="button" onClick={() => onJumpTab('work')} style={{ border: 0, background: 'transparent', color: 'var(--accent)', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
                Board
              </button>
            </div>
            {openTasks.map((t) => (
              <div key={t.id} className="mob-card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '10px 12px' }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {t.title}
                  </div>
                  <div style={{ fontSize: 11.5, color: palette.workbenches[t.workbench].accent, fontWeight: 600 }}>
                    {palette.workbenches[t.workbench].label}
                    {formatTaskStatus(t.status) ? ` · ${formatTaskStatus(t.status)}` : ''}
                  </div>
                </div>
              </div>
            ))}
          </section>
        )}
      </div>

      {/* Thumb-Zone Floating [+] FAB */}
      <button type="button" className="mob-fab" onClick={() => setFabSheetOpen(true)}>
        <PlusIcon size={18} />
        <span>New</span>
      </button>

      {fabSheetOpen && (
        <div className="mob-sheet-backdrop" onClick={() => setFabSheetOpen(false)}>
          <div className="mob-sheet" onClick={(e) => e.stopPropagation()} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 16, fontWeight: 700 }}>Start New Session</span>
              <button type="button" onClick={() => setFabSheetOpen(false)} className="mob-btn" style={{ minHeight: 32, width: 32, padding: 0 }}>
                <CloseIcon size={15} />
              </button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              {(['copilot', 'coding', 'research', 'quant'] as const).map((wb) => (
                <button
                  key={wb}
                  type="button"
                  onClick={() => {
                    setFabSheetOpen(false);
                    onLaunchNewSession(wb);
                  }}
                  className="mob-card"
                  style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 9, padding: '12px' }}
                >
                  <WorkbenchOwlImage workbench={wb} size={28} />
                  <span style={{ fontSize: 13.5, fontWeight: 650 }}>{palette.workbenches[wb].label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
