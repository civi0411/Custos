import type {
  AssistantDraftSummary,
  MobileAutomationJob,
  MobileMcpServer,
  MobileTerminalSession,
  OpsAndDomainSnapshot,
  ProviderUsageEntry,
  QuantOrderSummary,
  QuantPositionSummary,
  QuantStrategySummary,
  ResearchAttemptSummary,
  ResearchClaimSummary,
} from '../domain/MobileModels';
import { isPackDisabledError, type DaemonTransportPort } from '../domain/TransportPorts';

function formatTrigger(trigger: unknown): string {
  if (!trigger || typeof trigger !== 'object') return 'Manual';
  const t = trigger as Record<string, unknown>;
  const kind = String(t.type ?? 'manual');
  if (kind === 'cron' && t.schedule) return String(t.schedule);
  if (kind === 'interval' && t.interval_secs) return `Every ${Number(t.interval_secs)}s`;
  if (kind === 'on_commit' && t.branch) return `On commit (${String(t.branch)})`;
  return kind.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}

function cleanTerminalTitle(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (!s || s === '$SHELL' || /^(?:\/.*\/)?(?:zsh|bash|sh|fish)$/.test(s)) return 'Terminal';
  return s;
}

export class TerminalAndOpsService {
  constructor(private readonly transport: DaemonTransportPort) {}

  async listTerminals(workspaceId?: string): Promise<MobileTerminalSession[]> {
    const res = await this.transport.call<Array<Record<string, unknown>>>('v1.terminal.list', {
      ...(workspaceId ? { workspace_id: workspaceId } : {}),
    });
    if (!Array.isArray(res)) return [];
    return res.map((t) => {
      const statusObj =
        t.status && typeof t.status === 'object' ? (t.status as Record<string, unknown>) : null;
      const alive = statusObj ? statusObj.type === 'active' : t.alive !== false;
      return {
        id: String(t.id ?? t.session_id ?? ''),
        workspaceId: t.workspace_id ? String(t.workspace_id) : undefined,
        title: cleanTerminalTitle(t.title ?? t.command),
        cwd: t.working_dir ? String(t.working_dir) : t.cwd ? String(t.cwd) : undefined,
        alive,
      };
    });
  }

  async spawnTerminal(workspaceId: string, workingDir?: string): Promise<MobileTerminalSession> {
    const res = await this.transport.call<Record<string, unknown>>('v1.terminal.spawn', {
      workspace_id: workspaceId,
      ...(workingDir ? { working_dir: workingDir } : {}),
      cols: 80,
      rows: 26,
    });
    return {
      id: String(res.id ?? res.session_id ?? ''),
      workspaceId,
      title: cleanTerminalTitle(res.title ?? res.command),
      cwd: res.working_dir ? String(res.working_dir) : workingDir,
      alive: true,
    };
  }

  async readTerminal(sessionId: string, fromSeq = 0): Promise<{ text: string; nextSeq: number }> {
    const res = await this.transport.call<Record<string, unknown>>('v1.terminal.read', {
      session_id: sessionId,
      from_seq: fromSeq,
      max_bytes: 65536,
    });
    const rawText = String(res?.data ?? res?.output ?? '');
    const clean = rawText
      .replace(/\x1B\][^\x07\x1B]*(?:\x07|\x1B\\)/g, '')
      .replace(/\x1B\[[0-9;?]*[ -/]*[@-~]|\x1B[@-_]/g, '')
      .replace(/%[ \t]*\r/g, '')
      .replace(/\r\n/g, '\n')
      .replace(/[^\n]*\r/g, '');
    const nextSeq = Number(res?.next_seq ?? res?.nextSeq ?? fromSeq);
    return { text: clean, nextSeq };
  }

  async writeTerminal(sessionId: string, data: string): Promise<void> {
    await this.transport.call('v1.terminal.write', {
      session_id: sessionId,
      data,
    });
  }

  async terminateTerminal(sessionId: string): Promise<void> {
    await this.transport.call('v1.terminal.terminate', { session_id: sessionId });
  }

  async loadOpsAndDomains(): Promise<OpsAndDomainSnapshot> {
    const [
      stratRes,
      ordRes,
      claimsRes,
      expRes,
      draftsRes,
      autoRes,
      mcpRes,
      mcpToolsRes,
      usageRes,
      metricsRes,
    ] = await Promise.allSettled([
      this.transport.call<{ strategies?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>>('v1.quant.strategies.list', {}),
      this.transport.call<{ orders?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>>('v1.quant.orders.list', {}),
      this.transport.call<Array<Record<string, unknown>>>('v1.research.claims.list', {}),
      this.transport.call<{ attempts?: Array<Record<string, unknown>> }>('v1.experiment.list', {}),
      this.transport.call<Array<Record<string, unknown>>>('v1.assistant.drafts.list', {}),
      this.transport.call<Array<Record<string, unknown>> | { jobs?: Array<Record<string, unknown>> }>('v1.automation.jobs.list', {}),
      this.transport.call<{ servers?: Array<Record<string, unknown>>; active_prefixes?: string[] }>('v1.mcp.servers.list', {}),
      this.transport.call<{ tools?: Array<Record<string, unknown>> }>('v1.mcp.tools.list', {}),
      this.transport.call<Record<string, unknown>>('v1.providers.usage', { include_quota: true }),
      this.transport.call<Record<string, unknown>>('v1.sessions.metrics', {}),
    ]);

    const quantEnabled =
      stratRes.status === 'fulfilled' ||
      !isPackDisabledError(stratRes.status === 'rejected' ? String(stratRes.reason) : '');

    const stratArr =
      stratRes.status === 'fulfilled'
        ? Array.isArray(stratRes.value)
          ? stratRes.value
          : Array.isArray(stratRes.value?.strategies)
            ? stratRes.value.strategies
            : []
        : [];
    const quantStrategies: QuantStrategySummary[] = stratArr.map((s) => ({
      id: String(s.id ?? ''),
      name: String(s.name ?? s.id ?? 'Strategy'),
      status: String(s.status ?? 'active'),
      pbo: typeof s.latest_sharpe === 'number' ? s.latest_sharpe : typeof s.pbo === 'number' ? s.pbo : undefined,
    }));

    const ordArr =
      ordRes.status === 'fulfilled'
        ? Array.isArray(ordRes.value)
          ? ordRes.value
          : Array.isArray(ordRes.value?.orders)
            ? ordRes.value.orders
            : []
        : [];
    const quantTaskId = [...ordArr, ...stratArr]
      .map((entry) => String(entry.task_id ?? '').trim())
      .find(Boolean);
    const posRes = quantTaskId
      ? await this.transport
          .call<{ positions?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>>(
            'v1.quant.positions.list',
            { task_id: quantTaskId },
          )
          .catch(() => null)
      : null;
    const posArr = posRes
      ? Array.isArray(posRes)
        ? posRes
        : Array.isArray(posRes.positions)
          ? posRes.positions
          : []
      : [];
    const quantPositions: QuantPositionSummary[] = posArr.map((p) => ({
      symbol: String(p.symbol ?? ''),
      qty: Number(p.quantity ?? p.qty ?? 0),
      side: String(p.direction ?? p.side ?? 'long'),
      unrealizedPnl: typeof p.realized_pnl === 'number' ? p.realized_pnl : undefined,
    }));
    const quantOrders: QuantOrderSummary[] = ordArr.slice(0, 15).map((o) => ({
      id: String(o.id ?? ''),
      symbol: String(o.symbol ?? ''),
      direction: String(o.direction ?? 'buy'),
      qty: Number(o.quantity ?? o.qty ?? 0),
      status: String(o.status ?? 'draft'),
    }));

    const researchClaims: ResearchClaimSummary[] =
      claimsRes.status === 'fulfilled' && Array.isArray(claimsRes.value)
        ? claimsRes.value.slice(0, 20).map((c) => ({
            id: String(c.id ?? ''),
            statement: String(c.statement ?? ''),
            status: String(c.level ?? c.status ?? 'finding'),
            confidence: typeof c.confidence_score === 'number' ? c.confidence_score : undefined,
          }))
        : [];

    const researchAttempts: ResearchAttemptSummary[] =
      expRes.status === 'fulfilled' && Array.isArray(expRes.value?.attempts)
        ? expRes.value.attempts.map((a) => ({
            attemptId: String(a.id ?? a.attempt_id ?? ''),
            backend: String(a.backend ?? 'compute'),
            state: String(a.exec_state ?? a.state ?? 'unknown'),
          }))
        : [];

    const assistantDrafts: AssistantDraftSummary[] =
      draftsRes.status === 'fulfilled' && Array.isArray(draftsRes.value)
        ? draftsRes.value.slice(0, 15).map((d) => ({
            id: String(d.id ?? ''),
            title: String(d.title ?? 'Untitled draft'),
            kind: String(d.kind ?? 'note'),
            content: String(d.content ?? ''),
          }))
        : [];

    const rawAuto =
      autoRes.status === 'fulfilled'
        ? Array.isArray(autoRes.value)
          ? autoRes.value
          : Array.isArray(autoRes.value?.jobs)
            ? autoRes.value.jobs
            : []
        : [];

    const automations: MobileAutomationJob[] = rawAuto.map((j) => {
      const status = String(j.status ?? 'pending').toLowerCase();
      return {
        id: String(j.id ?? ''),
        name: String(j.name ?? 'Scheduled job'),
        schedule: j.trigger ? formatTrigger(j.trigger) : String(j.schedule ?? 'Manual'),
        enabled: status !== 'cancelled' && j.enabled !== false,
        lastRunAt: j.completed_at ? String(j.completed_at) : undefined,
      };
    });

    const toolsList =
      mcpToolsRes.status === 'fulfilled' && Array.isArray(mcpToolsRes.value?.tools)
        ? mcpToolsRes.value.tools
        : [];

    const activePrefixes = new Set(
      mcpRes.status === 'fulfilled' && Array.isArray(mcpRes.value?.active_prefixes)
        ? mcpRes.value.active_prefixes
        : [],
    );

    const mcpServers: MobileMcpServer[] =
      mcpRes.status === 'fulfilled' && Array.isArray(mcpRes.value?.servers)
        ? mcpRes.value.servers.map((s) => {
            const prefix = String(s.prefix ?? s.id ?? '');
            const toolCount = toolsList.filter((t) =>
              String(t.name ?? '').startsWith(`${prefix}__`) || String(t.server_prefix ?? '') === prefix,
            ).length;
            return {
              prefix,
              name: String(s.display_name ?? s.name ?? prefix),
              transport: String(s.transport_kind ?? s.transport ?? 'stdio'),
              enabled: Boolean(s.enabled) || activePrefixes.has(prefix),
              toolCount,
            };
          })
        : [];

    const providerUsage: ProviderUsageEntry[] = [];
    if (usageRes.status === 'fulfilled' && usageRes.value) {
      const quotas = Array.isArray(usageRes.value.quotas)
        ? (usageRes.value.quotas as Array<Record<string, unknown>>)
        : [];
      for (const q of quotas) {
        const windows = Array.isArray(q.windows)
          ? (q.windows as Array<Record<string, unknown>>)
          : [];
        for (const w of windows) {
          providerUsage.push({
            provider: `${String(q.account_id ?? 'Account')} · ${String(w.name ?? 'Window')}`,
            tokensIn: 0,
            tokensOut: 0,
            costUsd: 0,
            quotaPercent: typeof w.used_percent === 'number' ? w.used_percent : null,
          });
        }
      }
    }
    if (metricsRes.status === 'fulfilled' && metricsRes.value) {
      const m = metricsRes.value;
      const tin = Number(m.tokens_in ?? 0);
      const tout = Number(m.tokens_out ?? 0);
      const cost = Number(m.estimated_cost_usd ?? 0);
      if (tin > 0 || tout > 0) {
        providerUsage.unshift({
          provider: 'Total Usage',
          tokensIn: tin,
          tokensOut: tout,
          costUsd: cost,
          quotaPercent: null,
        });
      }
    }

    return {
      quantEnabled,
      quantStrategies,
      quantPositions,
      quantOrders,
      researchClaims,
      researchAttempts,
      assistantDrafts,
      automations,
      mcpServers,
      providerUsage,
    };
  }

  async toggleAutomation(jobId: string, enabled: boolean): Promise<void> {
    await this.transport.call('v1.automation.jobs.toggle', { job_id: jobId, enabled });
  }

  async runAutomationNow(jobId: string): Promise<void> {
    await this.transport.call('v1.automation.jobs.run', { job_id: jobId, force_execute: true });
  }

  async toggleMcpServer(prefix: string, enabled: boolean): Promise<void> {
    await this.transport.call('v1.mcp.servers.toggle', { prefix, enabled });
  }

  getStorageQuota(): Promise<Record<string, unknown>> {
    return this.transport.call<Record<string, unknown>>('v1.system.storage.quota.get', {});
  }

  pruneStorage(): Promise<Record<string, unknown>> {
    return this.transport.call<Record<string, unknown>>('v1.system.storage.prune', {
      prune_expired_commands: true,
      prune_outbox_messages: true,
      prune_telemetry_older_than_days: 14,
      vacuum: true,
    });
  }

  getSystemMetrics(): Promise<Record<string, unknown>> {
    return this.transport.call<Record<string, unknown>>('v1.system.metrics', {});
  }

  async loadLocalModelsState(): Promise<{
    hardware: {
      chip_name: string;
      total_ram_bytes: number;
      free_ram_bytes: number;
      metal_vram_limit_bytes: number;
    } | null;
    instances: Array<{ instance_id: string; model_name: string; model_path: string; context_limit: number }>;
    models: Array<{ file_path: string; model_name: string; quantization: string; file_size_bytes: number }>;
  }> {
    const [hw, inst, list] = await Promise.allSettled([
      this.transport.call<Record<string, unknown>>('v1.local_models.hardware', {}),
      this.transport.call<{ instances?: Array<Record<string, unknown>> }>('v1.local_models.instances', {}),
      this.transport.call<{ models?: Array<Record<string, unknown>> }>('v1.local_models.list', {}),
    ]);
    return {
      hardware: hw.status === 'fulfilled' ? (hw.value as any) : null,
      instances: inst.status === 'fulfilled' && Array.isArray(inst.value?.instances) ? (inst.value.instances as any) : [],
      models: list.status === 'fulfilled' && Array.isArray(list.value?.models) ? (list.value.models as any) : [],
    };
  }

  async loadLocalModel(modelPath: string): Promise<void> {
    await this.transport.call('v1.local_models.ensure', { model_path: modelPath });
  }

  async unloadLocalModel(modelPath: string): Promise<void> {
    await this.transport.call('v1.local_models.unload', { model_path: modelPath });
  }
}
