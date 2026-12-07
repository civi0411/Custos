import React, { useCallback, useEffect, useState } from 'react';
import type { OpsAndDomainSnapshot, TriageSnapshot } from '@mobile-core/index';
import { useMobileCore } from '../providers/MobileCoreProvider';
import { CheckIcon, CloseIcon, RefreshIcon, ShieldAlertIcon } from '../components/MobileIcons';
import { MobileSetupSheet } from '../components/MobileSetupSheet';
import { MobileSettingsSheet } from '../components/MobileSettingsSheet';

type OpsSubTab = 'guard' | 'automations' | 'usage';

export const OpsScreen: React.FC<{ isActive?: boolean }> = ({ isActive = true }) => {
  const { core, liveTick, showToast } = useMobileCore();
  const [subTab, setSubTab] = useState<OpsSubTab>('guard');
  const [triage, setTriage] = useState<TriageSnapshot | null>(null);
  const [ops, setOps] = useState<OpsAndDomainSnapshot | null>(null);
  const [haltArmed, setHaltArmed] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const load = useCallback(async () => {
    const [tr, op] = await Promise.all([
      core.triage.loadSnapshot().catch(() => null),
      core.ops.loadOpsAndDomains().catch(() => null),
    ]);
    setTriage(tr);
    setOps(op);
  }, [core.ops, core.triage]);

  useEffect(() => {
    if (!isActive || (typeof document !== 'undefined' && document.hidden)) return;
    void load();
  }, [isActive, load, liveTick]);

  const pending = triage?.pendingTotal ?? 0;

  return (
    <div className="mob-content" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <h1 style={{ margin: 0, fontSize: 20, fontWeight: 750, letterSpacing: -0.35 }}>Ops</h1>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            aria-label="Refresh ops"
            onClick={() => void load().then(() => showToast('Ops refreshed'))}
            className="mob-btn"
            style={{ minHeight: 36, width: 36, padding: 0, borderRadius: 10 }}
          >
            <RefreshIcon size={15} />
          </button>
          <button
            type="button"
            onClick={() => setSetupOpen(true)}
            className="mob-pill"
            style={{ minHeight: 36, fontSize: 12, fontWeight: 600, color: 'var(--fg-editor)' }}
          >
            Setup &amp; GitHub
          </button>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="mob-pill"
            style={{ minHeight: 36, fontSize: 12, fontWeight: 600, color: 'var(--fg-editor)' }}
          >
            Settings
          </button>
        </div>
      </div>

      {/* Segmented [Guard | Automations & MCP | Usage] */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4, background: 'var(--surface-0)', border: '1px solid var(--border-subtle)', borderRadius: 12, padding: 4 }}>
        {(
          [
            { id: 'guard', label: pending > 0 ? `Guard (${pending})` : 'Guard' },
            { id: 'automations', label: 'MCP & Jobs' },
            { id: 'usage', label: 'Usage' },
          ] as const
        ).map((tab) => {
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              style={{
                border: 0,
                borderRadius: 9,
                minHeight: 34,
                fontSize: 12,
                fontWeight: active ? 650 : 500,
                background: active ? 'var(--surface-2)' : 'transparent',
                color: active ? 'var(--fg-editor)' : 'var(--fg-muted)',
                cursor: 'pointer',
              }}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* 1. Security Guard & 4-Workbench Snapshots */}
      {subTab === 'guard' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {triage && triage.permissions.map((perm) => (
            <div key={perm.requestId} className="mob-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontSize: 14, fontWeight: 650 }}>Allow {perm.toolName}?</div>
              {perm.commandPreview && <pre className="mob-pre mob-mono">{perm.commandPreview}</pre>}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await core.triage.resolvePermission(perm.requestId, true);
                      showToast('Allowed');
                      await load();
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
                      await load();
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : String(err));
                    }
                  }}
                  className="mob-btn mob-btn-danger"
                >
                  <CloseIcon size={14} /> Deny
                </button>
              </div>
            </div>
          ))}

          {triage && triage.outboxItems.map((item) => (
            <div key={item.id} className="mob-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontSize: 14, fontWeight: 650 }}>{item.title}</div>
              <div style={{ fontSize: 12, color: 'var(--fg-muted)' }}>Recipient: {item.recipient}</div>
              {item.payloadSummary && <div style={{ fontSize: 12.5, color: 'var(--fg-subtle)' }}>{item.payloadSummary}</div>}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await core.triage.approveAndSendOutbox(item.id, item.payloadDigest);
                      showToast('Approved and sent');
                      await load();
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : String(err));
                    }
                  }}
                  className="mob-btn mob-btn-primary"
                >
                  Approve &amp; Send
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await core.triage.rejectOutbox(item.id);
                      showToast('Declined');
                      await load();
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : String(err));
                    }
                  }}
                  className="mob-btn mob-btn-danger"
                >
                  Decline
                </button>
              </div>
            </div>
          ))}

          {triage && triage.memoryProposals.map((m) => (
            <div key={m.proposalId} className="mob-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontSize: 13.5 }}>
                <strong>{m.subject}</strong> {m.predicate} <strong>{m.object}</strong>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await core.triage.resolveMemory(m.proposalId, true);
                      showToast('Saved to memory');
                      await load();
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : String(err));
                    }
                  }}
                  className="mob-btn mob-btn-primary"
                >
                  Remember
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await core.triage.resolveMemory(m.proposalId, false);
                      showToast('Dismissed');
                      await load();
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : String(err));
                    }
                  }}
                  className="mob-btn"
                >
                  Dismiss
                </button>
              </div>
            </div>
          ))}

          {/* F02-Honest 2-Step Quant Safety Guard */}
          {(triage?.quantEnabled || ops?.quantEnabled) && (
            <div className="mob-card" style={{ display: 'flex', flexDirection: 'column', gap: 9, borderColor: haltArmed ? 'rgba(242,120,120,0.55)' : 'var(--border-subtle)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <ShieldAlertIcon size={16} color="var(--task-failed)" />
                <span style={{ fontSize: 14, fontWeight: 650 }}>Quant Safety Guard</span>
              </div>
              <div style={{ fontSize: 12, color: 'var(--fg-muted)', lineHeight: 1.45 }}>
                Cancels local draft and awaiting-permit tickets only. Does not cancel live broker orders.
              </div>
              {ops &&
                (ops.quantStrategies.length > 0 ||
                  ops.quantPositions.length > 0 ||
                  ops.quantOrders.length > 0) && (
                  <div style={{ fontSize: 12, color: 'var(--fg-subtle)' }}>
                    {[
                      ops.quantStrategies.length > 0
                        ? `${ops.quantStrategies.length} strategies`
                        : '',
                      ops.quantPositions.length > 0
                        ? `${ops.quantPositions.length} positions`
                        : '',
                      ops.quantOrders.length > 0
                        ? `${ops.quantOrders.length} draft tickets`
                        : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                )}
              {!haltArmed ? (
                <button type="button" onClick={() => setHaltArmed(true)} className="mob-btn mob-btn-danger">
                  Halt Draft Tickets…
                </button>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <button
                    type="button"
                    onClick={async () => {
                      await core.triage.haltDraftQuantTickets();
                      setHaltArmed(false);
                      showToast('Draft Quant tickets halted');
                      await load();
                    }}
                    className="mob-btn mob-btn-danger"
                    style={{ fontWeight: 700 }}
                  >
                    Confirm Halt
                  </button>
                  <button type="button" onClick={() => setHaltArmed(false)} className="mob-btn">
                    Cancel
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Workbench Pulse Cards (Quant, Research, Copilot) */}
          {ops && (ops.quantStrategies.length > 0 || ops.quantOrders.length > 0) && (
            <div className="mob-card" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--wb-quant)' }}>
                Quant Strategies &amp; Draft Tickets
              </div>
              {ops.quantStrategies.slice(0, 3).map((s) => (
                <div key={s.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5 }}>
                  <span>{s.name}</span>
                  <span className="mob-mono" style={{ color: 'var(--fg-muted)', fontSize: 11.5 }}>{s.status}</span>
                </div>
              ))}
              {ops.quantOrders.slice(0, 3).map((o) => (
                <div key={o.id} className="mob-mono" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: 'var(--fg-subtle)' }}>
                  <span>{o.direction.toUpperCase()} {o.qty} {o.symbol}</span>
                  <span>{o.status}</span>
                </div>
              ))}
            </div>
          )}

          {ops && (ops.researchClaims.length > 0 || ops.researchAttempts.length > 0) && (
            <div className="mob-card" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--wb-research)' }}>
                Research Claims &amp; Experiments
              </div>
              {ops.researchClaims.slice(0, 3).map((c) => (
                <div key={c.id} style={{ fontSize: 12.5, color: 'var(--fg-subtle)' }}>
                  {c.statement}
                </div>
              ))}
              {ops.researchAttempts.length > 0 && (
                <div className="mob-mono" style={{ fontSize: 11.5, color: 'var(--fg-muted)' }}>
                  {ops.researchAttempts.length} compute experiment{ops.researchAttempts.length === 1 ? '' : 's'}
                </div>
              )}
            </div>
          )}

          {ops && ops.assistantDrafts.length > 0 && (
            <div className="mob-card" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--wb-copilot)' }}>
                Copilot Drafts ({ops.assistantDrafts.length})
              </div>
              {ops.assistantDrafts.slice(0, 3).map((d) => (
                <div key={d.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12.5 }}>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.title}</span>
                  <span className="mob-mono" style={{ color: 'var(--fg-muted)', fontSize: 11 }}>{d.kind}</span>
                </div>
              ))}
            </div>
          )}

          {pending === 0 &&
            !(triage?.quantEnabled || ops?.quantEnabled) &&
            !(ops && (ops.researchClaims.length > 0 || ops.assistantDrafts.length > 0)) && (
            <div className="mob-card" style={{ fontSize: 13, color: 'var(--fg-muted)', textAlign: 'center', padding: 20 }}>
              All clear
            </div>
          )}
        </div>
      )}

      {/* 2. MCP Servers & Scheduled Automations */}
      {subTab === 'automations' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--fg-muted)', textTransform: 'uppercase', letterSpacing: 0.6 }}>
              {ops && ops.mcpServers.length > 0 ? `MCP Servers (${ops.mcpServers.length})` : 'MCP Servers'}
            </span>
            {!ops || ops.mcpServers.length === 0 ? (
              <div className="mob-card" style={{ fontSize: 13, color: 'var(--fg-muted)', textAlign: 'center', padding: 18 }}>
                No MCP servers
              </div>
            ) : (
              ops.mcpServers.map((srv) => (
                <div key={srv.prefix} className="mob-card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 650 }}>{srv.name}</div>
                    {srv.toolCount > 0 && (
                      <div style={{ fontSize: 11.5, color: 'var(--fg-muted)' }}>
                        {srv.toolCount} tool{srv.toolCount === 1 ? '' : 's'}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await core.ops.toggleMcpServer(srv.prefix, !srv.enabled);
                      showToast(srv.enabled ? `Disabled ${srv.name}` : `Enabled ${srv.name}`);
                      await load();
                    }}
                    className={`mob-btn ${srv.enabled ? 'mob-btn-primary' : ''}`}
                    style={{ minHeight: 32, fontSize: 12 }}
                  >
                    {srv.enabled ? 'Enabled' : 'Off'}
                  </button>
                </div>
              ))
            )}
          </section>

          <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--fg-muted)', textTransform: 'uppercase', letterSpacing: 0.6 }}>
              {ops && ops.automations.length > 0 ? `Automations (${ops.automations.length})` : 'Automations'}
            </span>
            {!ops || ops.automations.length === 0 ? (
              <div className="mob-card" style={{ fontSize: 13, color: 'var(--fg-muted)', textAlign: 'center', padding: 18 }}>
                No automations
              </div>
            ) : (
              ops.automations.map((job) => (
                <div key={job.id} className="mob-card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 650 }}>{job.name}</div>
                    <div className="mob-mono" style={{ fontSize: 11, color: 'var(--fg-muted)' }}>{job.schedule}</div>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      onClick={async () => {
                        await core.ops.runAutomationNow(job.id);
                        showToast(`Triggered ${job.name}`);
                        await load();
                      }}
                      className="mob-btn"
                      style={{ minHeight: 30, fontSize: 11.5 }}
                    >
                      Run now
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await core.ops.toggleAutomation(job.id, !job.enabled);
                        showToast(job.enabled ? 'Paused' : 'Enabled');
                        await load();
                      }}
                      className={`mob-btn ${job.enabled ? 'mob-btn-primary' : ''}`}
                      style={{ minHeight: 30, fontSize: 11.5 }}
                    >
                      {job.enabled ? 'On' : 'Off'}
                    </button>
                  </div>
                </div>
              ))
            )}
          </section>
        </div>
      )}

      {/* 3. Provider Usage & Quota Windows */}
      {subTab === 'usage' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {(!ops || ops.providerUsage.length === 0) && (
            <div className="mob-card" style={{ fontSize: 13, color: 'var(--fg-muted)', textAlign: 'center', padding: 20 }}>
              No usage yet
            </div>
          )}
          {(ops?.providerUsage ?? []).map((u, idx) => {
            const pct = typeof u.quotaPercent === 'number' ? Math.min(100, Math.max(0, u.quotaPercent)) : null;
            const barColor =
              pct === null
                ? 'var(--accent)'
                : pct >= 80
                  ? 'var(--task-failed)'
                  : pct >= 60
                    ? 'var(--task-blocked)'
                    : 'var(--task-done)';
            return (
              <div key={`${u.provider}-${idx}`} className="mob-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: 13.5, fontWeight: 650 }}>{u.provider}</span>
                  {pct !== null ? (
                    <span className="mob-mono" style={{ fontSize: 12, fontWeight: 700, color: barColor }}>
                      {Math.round(pct)}% used
                    </span>
                  ) : (
                    <span className="mob-mono" style={{ fontSize: 12, color: 'var(--fg-muted)' }}>
                      ${u.costUsd.toFixed(2)}
                    </span>
                  )}
                </div>
                {pct !== null ? (
                  <div style={{ height: 7, borderRadius: 999, background: 'var(--surface-2)', overflow: 'hidden' }}>
                    <div style={{ width: `${pct}%`, height: '100%', background: barColor }} />
                  </div>
                ) : (
                  <div className="mob-mono" style={{ fontSize: 11.5, color: 'var(--fg-muted)' }}>
                    In: {u.tokensIn.toLocaleString()} · Out: {u.tokensOut.toLocaleString()} tokens
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <MobileSetupSheet
        open={setupOpen}
        onClose={() => setSetupOpen(false)}
        onOpenSettings={() => setSettingsOpen(true)}
      />
      <MobileSettingsSheet
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onOpenSetup={() => setSetupOpen(true)}
      />
    </div>
  );
};
