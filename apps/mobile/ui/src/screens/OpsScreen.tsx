import React, { useCallback, useEffect, useState } from 'react';
import type { OpsAndDomainSnapshot, TriageSnapshot } from '@mobile-core/index';
import { useMobileCore } from '../providers/MobileCoreProvider';
import { CheckIcon, CloseIcon, RefreshIcon, ShieldAlertIcon } from '../components/MobileIcons';
import { HostLocalModelsCard } from '../components/HostLocalModelsCard';

type OpsSubTab = 'guard' | 'automations';

/**
 * Pure Operational Triage, Safety Guard, Domain Pulses, MCP Servers & Automations.
 * Account/GitHub setup, Usage quotas, and App Settings live exclusively in the top-bar Account Hub.
 */
export const OpsScreen: React.FC<{ isActive?: boolean }> = ({ isActive = true }) => {
  const { core, liveTick, showToast } = useMobileCore();
  const [subTab, setSubTab] = useState<OpsSubTab>('guard');
  const [triage, setTriage] = useState<TriageSnapshot | null>(null);
  const [ops, setOps] = useState<OpsAndDomainSnapshot | null>(null);
  const [haltArmed, setHaltArmed] = useState(false);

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
    <div className="mob-content" style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
      {/* Single-Row Operational Switcher + Refresh */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <div className="mob-segmented" style={{ gridTemplateColumns: '1fr 1fr', flex: 1 }}>
          <button
            type="button"
            className="mob-seg-btn"
            data-active={subTab === 'guard'}
            onClick={() => setSubTab('guard')}
          >
            {pending > 0 ? `Guard (${pending})` : 'Guard & Pulse'}
          </button>
          <button
            type="button"
            className="mob-seg-btn"
            data-active={subTab === 'automations'}
            onClick={() => setSubTab('automations')}
          >
            MCP &amp; Jobs
          </button>
        </div>
        <button
          type="button"
          aria-label="Refresh ops"
          onClick={() => void load().then(() => showToast('Ops refreshed'))}
          className="mob-icon-btn"
        >
          <RefreshIcon size={17} />
        </button>
      </div>

      {/* 1. Security Guard & Workbench Pulses */}
      {subTab === 'guard' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
          {triage && triage.permissions.map((perm) => (
            <div key={perm.requestId} className="mob-card" style={{ borderColor: 'rgba(245,184,76,0.45)', display: 'flex', flexDirection: 'column', gap: 9 }}>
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
                      ops.quantStrategies.length > 0 ? `${ops.quantStrategies.length} strategies` : '',
                      ops.quantPositions.length > 0 ? `${ops.quantPositions.length} positions` : '',
                      ops.quantOrders.length > 0 ? `${ops.quantOrders.length} draft tickets` : '',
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

          {/* Host GPU & Local Model Instances */}
          <HostLocalModelsCard isActive={isActive} />

          {/* Workbench Domain Pulse Groups */}
          {ops && (ops.quantStrategies.length > 0 || ops.quantOrders.length > 0) && (
            <section style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span className="mob-section-label" style={{ color: 'var(--wb-quant)', paddingLeft: 4 }}>
                Quant Strategies &amp; Draft Tickets
              </span>
              <div className="mob-group">
                {ops.quantStrategies.slice(0, 3).map((s) => (
                  <div key={s.id} className="mob-row-static" style={{ justifyContent: 'space-between', minHeight: 42 }}>
                    <span style={{ fontSize: 13.5, fontWeight: 600 }}>{s.name}</span>
                    <span className="mob-mono" style={{ color: 'var(--fg-muted)', fontSize: 11.5 }}>{s.status}</span>
                  </div>
                ))}
                {ops.quantOrders.slice(0, 3).map((o) => (
                  <div key={o.id} className="mob-row-static mob-mono" style={{ justifyContent: 'space-between', minHeight: 40, fontSize: 12, color: 'var(--fg-subtle)' }}>
                    <span>{o.direction.toUpperCase()} {o.qty} {o.symbol}</span>
                    <span>{o.status}</span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {ops && (ops.researchClaims.length > 0 || ops.researchAttempts.length > 0) && (
            <section style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span className="mob-section-label" style={{ color: 'var(--wb-research)', paddingLeft: 4 }}>
                Research Claims &amp; Experiments
              </span>
              <div className="mob-group">
                {ops.researchClaims.slice(0, 3).map((c) => (
                  <div key={c.id} className="mob-row-static" style={{ fontSize: 13, color: 'var(--fg-subtle)' }}>
                    {c.statement}
                  </div>
                ))}
                {ops.researchAttempts.length > 0 && (
                  <div className="mob-row-static mob-mono" style={{ fontSize: 11.5, color: 'var(--fg-muted)', minHeight: 38 }}>
                    {ops.researchAttempts.length} compute experiment{ops.researchAttempts.length === 1 ? '' : 's'}
                  </div>
                )}
              </div>
            </section>
          )}

          {ops && ops.assistantDrafts.length > 0 && (
            <section style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span className="mob-section-label" style={{ color: 'var(--wb-copilot)', paddingLeft: 4 }}>
                Copilot Drafts ({ops.assistantDrafts.length})
              </span>
              <div className="mob-group">
                {ops.assistantDrafts.slice(0, 3).map((d) => (
                  <div key={d.id} className="mob-row-static" style={{ justifyContent: 'space-between', minHeight: 42 }}>
                    <span style={{ fontSize: 13.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.title}</span>
                    <span className="mob-mono" style={{ color: 'var(--fg-muted)', fontSize: 11, flexShrink: 0 }}>{d.kind}</span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {pending === 0 &&
            !(triage?.quantEnabled || ops?.quantEnabled) &&
            !(ops && (ops.researchClaims.length > 0 || ops.assistantDrafts.length > 0)) && (
              <div className="mob-group">
                <div className="mob-row-static" style={{ justifyContent: 'center', fontSize: 13.5, color: 'var(--fg-muted)', padding: 24 }}>
                  All clear — no pending approvals or alerts.
                </div>
              </div>
            )}
        </div>
      )}

      {/* 2. MCP Servers & Scheduled Automations */}
      {subTab === 'automations' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <section style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            <span className="mob-section-label" style={{ paddingLeft: 4 }}>
              {ops && ops.mcpServers.length > 0 ? `MCP Servers (${ops.mcpServers.length})` : 'MCP Servers'}
            </span>
            <div className="mob-group">
              {!ops || ops.mcpServers.length === 0 ? (
                <div className="mob-row-static" style={{ justifyContent: 'center', fontSize: 13, color: 'var(--fg-muted)', padding: 20 }}>
                  No MCP servers configured.
                </div>
              ) : (
                ops.mcpServers.map((srv) => (
                  <div key={srv.prefix} className="mob-row-static" style={{ justifyContent: 'space-between' }}>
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
                      style={{ minHeight: 36, fontSize: 12 }}
                    >
                      {srv.enabled ? 'Enabled' : 'Off'}
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>

          <section style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            <span className="mob-section-label" style={{ paddingLeft: 4 }}>
              {ops && ops.automations.length > 0 ? `Automations (${ops.automations.length})` : 'Automations'}
            </span>
            <div className="mob-group">
              {!ops || ops.automations.length === 0 ? (
                <div className="mob-row-static" style={{ justifyContent: 'center', fontSize: 13, color: 'var(--fg-muted)', padding: 20 }}>
                  No scheduled automations.
                </div>
              ) : (
                ops.automations.map((job) => (
                  <div key={job.id} className="mob-row-static" style={{ justifyContent: 'space-between', gap: 8 }}>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 14, fontWeight: 650 }}>{job.name}</div>
                      <div className="mob-mono" style={{ fontSize: 11, color: 'var(--fg-muted)' }}>{job.schedule}</div>
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                      <button
                        type="button"
                        onClick={async () => {
                          await core.ops.runAutomationNow(job.id);
                          showToast(`Triggered ${job.name}`);
                          await load();
                        }}
                        className="mob-btn"
                        style={{ minHeight: 36, fontSize: 12 }}
                      >
                        Run
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await core.ops.toggleAutomation(job.id, !job.enabled);
                          showToast(job.enabled ? 'Paused' : 'Enabled');
                          await load();
                        }}
                        className={`mob-btn ${job.enabled ? 'mob-btn-primary' : ''}`}
                        style={{ minHeight: 36, fontSize: 12 }}
                      >
                        {job.enabled ? 'On' : 'Off'}
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
