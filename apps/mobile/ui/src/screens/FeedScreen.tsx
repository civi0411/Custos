import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  formatRelativeTime,
  groupWorkspacesByRepo,
  type MobilePersona,
  type MobileSessionSummary,
  type MobileTerminalSession,
  type MobileWorkbenchId,
  type MobileWorkspace,
  type TriageSnapshot,
} from '@mobile-core/index';
import { useMobileCore } from '../providers/MobileCoreProvider';
import { MobileBotAvatar, WorkbenchOwlImage } from '../components/MobileBotAvatar';
import {
  CheckIcon,
  ChevronRightIcon,
  GitBranchIcon,
  GitHubIcon,
  MonitorIcon,
  PinIcon,
  RefreshIcon,
  TerminalIcon,
} from '../components/MobileIcons';

export const FeedScreen: React.FC<{
  isActive?: boolean;
  onOpenWorkspace: (ws: MobileWorkspace, wb?: MobileWorkbenchId, seedPrompt?: string) => void;
  onOpenSession: (session: MobileSessionSummary) => void;
  onOpenPersona: (persona: MobilePersona) => void;
  onOpenLauncher: (mode?: 'host' | 'github' | 'quick') => void;
  onJumpTab: (tab: 'work' | 'sessions' | 'team' | 'ops') => void;
  onUrgentCountChange: (count: number) => void;
}> = ({
  isActive = true,
  onOpenWorkspace,
  onOpenSession,
  onOpenPersona,
  onOpenLauncher,
  onJumpTab,
  onUrgentCountChange,
}) => {
  const { core, activeHost, connectionState, palette, liveTick, showToast, reconnect } =
    useMobileCore();
  const [loading, setLoading] = useState(true);
  const [triage, setTriage] = useState<TriageSnapshot | null>(null);
  const [personas, setPersonas] = useState<MobilePersona[]>([]);
  const [sessions, setSessions] = useState<MobileSessionSummary[]>([]);
  const [workspaces, setWorkspaces] = useState<MobileWorkspace[]>([]);
  const [terminals, setTerminals] = useState<MobileTerminalSession[]>([]);

  const loadFeed = useCallback(async () => {
    try {
      const [tr, pe, se, ws, tm] = await Promise.all([
        core.triage.loadSnapshot().catch(() => null),
        core.team.listPersonas().catch(() => []),
        core.sessions.listSessions().catch(() => []),
        core.work.listWorkspaces().catch(() => []),
        core.ops.listTerminals().catch(() => []),
      ]);
      if (tr) {
        setTriage(tr);
        onUrgentCountChange(tr.pendingTotal);
      }
      setPersonas(pe);
      setSessions(se);
      setWorkspaces(ws);
      setTerminals(tm.filter((t) => t.alive));
    } finally {
      setLoading(false);
    }
  }, [core.ops, core.sessions, core.team, core.triage, core.work, onUrgentCountChange]);

  useEffect(() => {
    if (!isActive || (typeof document !== 'undefined' && document.hidden)) return;
    void loadFeed();
  }, [isActive, loadFeed, liveTick]);

  const boss = personas.find((p) => p.roleTier === 'boss' || p.id === 'boss');
  const topBots = personas.filter((p) => p.id !== boss?.id).slice(0, 4);
  const repoGroups = useMemo(() => groupWorkspacesByRepo(workspaces), [workspaces]);

  const liveSessions = useMemo(
    () =>
      sessions
        .filter(
          (s) =>
            !s.isUntouchedEmpty &&
            !(s.title === 'New chat' && !s.preview && s.urgency === 'done'),
        )
        .slice(0, 4),
    [sessions],
  );
  const activeRunCount = useMemo(
    () => sessions.filter((s) => s.urgency === 'working' || s.urgency === 'needs_you').length,
    [sessions],
  );
  const termCountByWs = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of terminals) {
      if (t.workspaceId) map.set(t.workspaceId, (map.get(t.workspaceId) ?? 0) + 1);
    }
    return map;
  }, [terminals]);
  const sessionCountByWs = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of sessions) {
      if (s.workspaceId && (s.urgency === 'working' || s.urgency === 'needs_you')) {
        map.set(s.workspaceId, (map.get(s.workspaceId) ?? 0) + 1);
      }
    }
    return map;
  }, [sessions]);

  const urgentPersonaItems = (triage?.personaItems ?? []).filter((i) => i.bucket === 'needs_you');
  const previewWorkspaces = workspaces.slice(0, 3);

  const statusColor =
    connectionState === 'connected'
      ? 'var(--task-active)'
      : connectionState === 'connecting'
        ? 'var(--task-blocked)'
        : 'var(--task-failed)';

  return (
    <div style={{ position: 'relative', height: '100%', display: 'flex', flexDirection: 'column' }}>
      <div className="mob-content mob-content-float" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        {/* 1. Urgent Needs-You Triage */}
        {triage && triage.pendingTotal > 0 && (
          <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div className="mob-section-head">
              <span className="mob-section-label" style={{ color: 'var(--task-blocked)' }}>
                Needs You ({triage.pendingTotal})
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                {urgentPersonaItems.length >= 2 && (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await core.triage.batchResolvePersonaItems(
                          urgentPersonaItems.map((i) => i.id),
                          'approve',
                        );
                        showToast(`Approved ${urgentPersonaItems.length} items`);
                        await loadFeed();
                      } catch (err) {
                        showToast(err instanceof Error ? err.message : String(err));
                      }
                    }}
                    className="mob-btn mob-btn-primary"
                    style={{ minHeight: 34, padding: '0 10px', fontSize: 11.5 }}
                  >
                    Approve All ({urgentPersonaItems.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onJumpTab('ops')}
                  style={{ border: 0, background: 'transparent', color: 'var(--accent)', fontSize: 12, fontWeight: 600, cursor: 'pointer', minHeight: 32 }}
                >
                  All Guard
                </button>
              </div>
            </div>

            {triage.permissions.slice(0, 2).map((perm) => (
              <div
                key={perm.requestId}
                className="mob-card"
                style={{ borderColor: 'rgba(245,184,76,0.45)', display: 'flex', flexDirection: 'column', gap: 9 }}
              >
                <div style={{ fontSize: 14, fontWeight: 650 }}>Allow {perm.toolName}?</div>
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

            {urgentPersonaItems.slice(0, 2).map((item) => (
              <div key={item.id} className="mob-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                  <MobileBotAvatar botId={item.personaId} isBoss={item.personaId === 'boss'} size={32} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 650 }}>{item.title}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--fg-muted)' }}>{item.personaName}</div>
                  </div>
                </div>
                {(item.questionPrompt || item.body) && (
                  <div style={{ fontSize: 12.5, color: 'var(--fg-subtle)', lineHeight: 1.45 }}>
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
                      style={{ minHeight: 36, fontSize: 12.5 }}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </section>
        )}

        {/* 2. Host Live Mirror Card — Explicitly answers "What is open on my computer right now?" */}
        <section style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
          <div className="mob-section-head">
            <span className="mob-section-label">On This Computer</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <button
                type="button"
                aria-label="Refresh home"
                onClick={() => void loadFeed().then(() => showToast('Refreshed'))}
                style={{ border: 0, background: 'transparent', color: 'var(--fg-muted)', padding: 4, cursor: 'pointer', display: 'inline-flex', alignItems: 'center' }}
              >
                <RefreshIcon size={14} />
              </button>
              <button
                type="button"
                onClick={() => onJumpTab('work')}
                style={{ border: 0, background: 'transparent', color: 'var(--accent)', fontSize: 12, fontWeight: 600, cursor: 'pointer', minHeight: 28 }}
              >
                Inspect Host
              </button>
            </div>
          </div>

          {loading ? (
            <div className="mob-skeleton" style={{ height: 132 }} />
          ) : (
            <div className="mob-group">
              <button
                type="button"
                onClick={() => onJumpTab('work')}
                className="mob-row"
              >
                <span className="mob-tile">
                  <MonitorIcon size={20} color="var(--fg-editor)" />
                  <span className="mob-status-ring" style={{ background: statusColor }} />
                </span>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 15.5, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {activeHost?.name || 'Local Host'}
                  </div>
                  <div style={{ fontSize: 12.5, color: 'var(--fg-muted)', marginTop: 2 }}>
                    {repoGroups.length} {repoGroups.length === 1 ? 'repo' : 'repos'} · {workspaces.length} open · {terminals.length} {terminals.length === 1 ? 'terminal' : 'terminals'}
                    {activeRunCount > 0 ? ` · ${activeRunCount} live` : ''}
                  </div>
                </div>
                <ChevronRightIcon size={16} color="var(--fg-muted)" />
              </button>

              {(connectionState === 'error' || connectionState === 'disconnected') && (
                <div className="mob-row-static" style={{ justifyContent: 'space-between', background: 'rgba(242, 120, 120, 0.08)' }}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 650, color: 'var(--task-failed)' }}>
                      Host unreachable
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginTop: 1 }}>
                      Check Custos Desktop or tap Reconnect
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void reconnect()
                        .then(() => loadFeed())
                        .catch((err) => showToast(err instanceof Error ? err.message : 'Reconnect failed'))
                    }
                    className="mob-btn mob-btn-primary"
                    style={{ minHeight: 34, fontSize: 12, padding: '0 12px', flexShrink: 0 }}
                  >
                    Reconnect
                  </button>
                </div>
              )}

              {previewWorkspaces.map((ws) => {
                const tCount = termCountByWs.get(ws.id) ?? 0;
                const sCount = sessionCountByWs.get(ws.id) ?? 0;
                const dirty = ws.dirtyFileCount ?? 0;
                return (
                  <button
                    key={ws.id}
                    type="button"
                    onClick={() => onOpenWorkspace(ws, 'coding')}
                    className="mob-row"
                  >
                    <span className="mob-tile-sm">
                      <GitBranchIcon size={15} color={sCount > 0 ? 'var(--accent)' : 'var(--fg-subtle)'} />
                      {(sCount > 0 || dirty > 0) && (
                        <span
                          className={sCount > 0 ? 'mob-status-ring mob-dot-pulse' : 'mob-status-ring'}
                          style={{ width: 9, height: 9, background: sCount > 0 ? 'var(--accent)' : 'var(--task-blocked)' }}
                        />
                      )}
                    </span>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        {ws.isPinned && <PinIcon size={12} color="var(--wb-quant)" />}
                        <span style={{ fontSize: 15, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {ws.name}
                        </span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginTop: 2, fontSize: 12.5, color: 'var(--fg-muted)' }}>
                        <span className="mob-mono" style={{ fontSize: 12 }}>{ws.branch}</span>
                        {dirty > 0 && (
                          <span style={{ color: 'var(--task-blocked)', fontSize: 11.5, fontWeight: 550 }}>
                            · {dirty} changed
                          </span>
                        )}
                        {tCount > 0 && (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                            · <TerminalIcon size={11} /> {tCount}
                          </span>
                        )}
                        {sCount > 0 && (
                          <span style={{ color: 'var(--accent)', fontWeight: 600 }}>
                            · {sCount} live
                          </span>
                        )}
                      </div>
                    </div>
                    <ChevronRightIcon size={16} color="var(--fg-muted)" />
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => onOpenLauncher('github')}
                className="mob-row"
              >
                <span className="mob-tile-sm">
                  <GitHubIcon size={16} color="var(--fg-subtle)" />
                </span>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 14.5, fontWeight: 600 }}>Open or clone from GitHub</div>
                  <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginTop: 1 }}>
                    Paste repo, PR, or issue URL
                  </div>
                </div>
                <ChevronRightIcon size={16} color="var(--fg-muted)" />
              </button>
            </div>
          )}
        </section>

        {/* 3. Live & Recent Sessions */}
        {!loading && liveSessions.length > 0 && (
          <section style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            <div className="mob-section-head">
              <span className="mob-section-label">Sessions</span>
              <button
                type="button"
                onClick={() => onJumpTab('sessions')}
                style={{ border: 0, background: 'transparent', color: 'var(--accent)', fontSize: 12, fontWeight: 600, cursor: 'pointer', minHeight: 32 }}
              >
                See all
              </button>
            </div>
            <div className="mob-group">
              {liveSessions.map((s) => {
                const wb = palette.workbenches[s.workbench];
                const rel = formatRelativeTime(s.updatedAt);
                const wsMatch = workspaces.find((w) => w.id === s.workspaceId);
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => onOpenSession(s)}
                    className="mob-row"
                  >
                    <WorkbenchOwlImage workbench={s.workbench} size={26} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 14, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {s.title}
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--fg-muted)', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        <span style={{ color: wb.accent, fontWeight: 600 }}>{wb.label}</span>
                        {wsMatch ? ` · ${wsMatch.name}` : ''}
                        {rel ? ` · ${rel}` : ''}
                      </div>
                    </div>
                    <ChevronRightIcon size={16} color="var(--fg-muted)" />
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* 4. Boss & Specialists (Direct 1-tap open into Full-Screen Chat!) */}
        {!loading && (boss || topBots.length > 0) && (
          <section style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            <div className="mob-section-head">
              <span className="mob-section-label">Boss &amp; Team</span>
              <button
                type="button"
                onClick={() => onJumpTab('team')}
                style={{ border: 0, background: 'transparent', color: 'var(--accent)', fontSize: 12, fontWeight: 600, cursor: 'pointer', minHeight: 32 }}
              >
                Directory
              </button>
            </div>
            <div className="mob-group">
              {boss && (
                <button
                  type="button"
                  onClick={() => onOpenPersona(boss)}
                  className="mob-row"
                  style={{ background: 'linear-gradient(135deg, var(--surface-1), var(--surface-2))' }}
                >
                  <MobileBotAvatar botId={boss.id} isBoss remoteAvatar={boss.avatar} size={38} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 14.5, fontWeight: 700 }}>{boss.name}</div>
                    <div style={{ fontSize: 12, color: 'var(--fg-muted)', marginTop: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {boss.roleTitle}
                    </div>
                  </div>
                  <ChevronRightIcon size={16} color="var(--fg-muted)" />
                </button>
              )}
              {topBots.map((bot) => {
                const wb = palette.workbenches[bot.workbench];
                return (
                  <button
                    key={bot.id}
                    type="button"
                    onClick={() => onOpenPersona(bot)}
                    className="mob-row"
                  >
                    <MobileBotAvatar botId={bot.id} remoteAvatar={bot.avatar} size={32} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {bot.name}
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--fg-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {bot.roleTitle}
                      </div>
                    </div>
                    <span className="mob-chip" style={{ color: wb.accent, background: wb.softBg }}>
                      {wb.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
