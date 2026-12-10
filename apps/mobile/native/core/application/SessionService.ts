import { normalizeWorkbenchId, type MobileWorkbenchId } from '../domain/CustosThemeTokens';
import type {
  MobileModelOption,
  MobileSessionSummary,
  ReasoningEffort,
  SessionRunStep,
  SessionUrgencyBucket,
  ThreadMessage,
} from '../domain/MobileModels';
import type { DaemonTransportPort } from '../domain/TransportPorts';

export function formatRelativeTime(updatedAt?: string | number): string {
  if (updatedAt == null || updatedAt === '') return '';
  const ts =
    typeof updatedAt === 'number'
      ? updatedAt < 1e12
        ? updatedAt * 1000
        : updatedAt
      : /^\d+$/.test(String(updatedAt).trim())
        ? Number(updatedAt) < 1e12
          ? Number(updatedAt) * 1000
          : Number(updatedAt)
        : Date.parse(String(updatedAt));
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d`;
  return `${Math.floor(diffDay / 30)}mo`;
}

export class SessionService {
  static formatRelativeTime = formatRelativeTime;

  constructor(private readonly transport: DaemonTransportPort) {}

  async listSessions(): Promise<MobileSessionSummary[]> {
    const [sessionsRes, tasksRes] = await Promise.allSettled([
      this.transport.call<
        { sessions?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>
      >('v1.sessions.list', {}),
      this.transport.call<
        { tasks?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>
      >('v1.tasks.list', {}),
    ]);

    const rawSessions =
      sessionsRes.status === 'fulfilled'
        ? Array.isArray(sessionsRes.value)
          ? sessionsRes.value
          : Array.isArray(sessionsRes.value?.sessions)
            ? sessionsRes.value.sessions
            : []
        : [];

    const rawTasks =
      tasksRes.status === 'fulfilled'
        ? Array.isArray(tasksRes.value)
          ? tasksRes.value
          : Array.isArray(tasksRes.value?.tasks)
            ? tasksRes.value.tasks
            : []
        : [];

    const taskMap = new Map<string, Record<string, unknown>>();
    for (const t of rawTasks) {
      if (t.id) taskMap.set(String(t.id), t);
    }

    const mapped: MobileSessionSummary[] = rawSessions
      .filter((s) => {
        const taskId = String(s.task_id ?? s.attached_to ?? '');
        const task = taskId ? taskMap.get(taskId) : undefined;
        const meta =
          task?.metadata && typeof task.metadata === 'object'
            ? (task.metadata as Record<string, unknown>)
            : undefined;
        if (meta?.persona_id) return false;
        const label = String(task?.title ?? s.title ?? s.current_goal ?? '');
        return !/^\[(Boss\b|Room:)/i.test(label) && !/^Delegated to\s+/i.test(label);
      })
      .map((s) => {
        const id = String(s.id ?? '');
        const taskId = s.task_id
          ? String(s.task_id)
          : s.attached_to
            ? String(s.attached_to)
            : undefined;
        const task = taskId ? taskMap.get(taskId) : undefined;
        const contract =
          task?.contract && typeof task.contract === 'object'
            ? (task.contract as Record<string, unknown>)
            : undefined;
        const meta =
          task?.metadata && typeof task.metadata === 'object'
            ? (task.metadata as Record<string, unknown>)
            : undefined;
        const rawTitle = String(task?.title ?? s.title ?? s.current_goal ?? '').trim();
        const title =
          rawTitle && !/^(Conversation|Session)\s+ses_/i.test(rawTitle) ? rawTitle : 'New chat';
        const pack = String(contract?.pack_id ?? contract?.pack ?? s.workbench ?? 'copilot');
        const statusStr = String(task?.status ?? '').toLowerCase();
        const urgency: SessionUrgencyBucket =
          statusStr === 'blocked' || meta?.approval_required === 'true'
            ? 'needs_you'
            : statusStr === 'running' || statusStr === 'active'
              ? 'working'
              : 'done';

        return {
          id,
          title,
          workbench: normalizeWorkbenchId(pack),
          workspaceId: meta?.workspace_id ? String(meta.workspace_id) : undefined,
          taskId,
          taskTitle: task?.title ? String(task.title) : undefined,
          taskStatus: task?.status ? String(task.status) : undefined,
          urgency,
          preview:
            urgency === 'needs_you'
              ? 'Waiting for your decision'
              : urgency === 'working'
                ? 'Running now…'
                : statusStr === 'completed' || statusStr === 'succeeded' || statusStr === 'done'
                  ? 'Completed'
                  : statusStr === 'cancelled'
                    ? 'Stopped'
                    : statusStr === 'failed'
                      ? 'Needs retry'
                      : '',
          model: contract?.model ? String(contract.model) : undefined,
          updatedAt: s.updated_at ? String(s.updated_at) : undefined,
          isUntouchedEmpty:
            title === 'New chat' && urgency === 'done' && !statusStr,
        };
      });

    const toHydrate = mapped.filter((s) => s.title === 'New chat').slice(0, 12);
    await Promise.allSettled(
      toHydrate.map(async (session) => {
        const msgs = await this.loadMessages(session.id);
        session.messageCount = msgs.length;
        session.isUntouchedEmpty =
          msgs.length === 0 && session.title === 'New chat' && session.urgency === 'done';
        const firstUser = msgs.find((m) => m.role === 'user' && m.text.trim());
        if (firstUser) {
          session.title = firstUser.text.trim().split('\n')[0].slice(0, 48);
          session.preview = `${msgs.length} message${msgs.length === 1 ? '' : 's'}`;
          session.isUntouchedEmpty = false;
        }
      }),
    );
    return mapped;
  }

  async loadMessages(sessionId: string): Promise<ThreadMessage[]> {
    const res = await this.transport.call<
      { entries?: Array<Record<string, unknown>>; journal?: Array<Record<string, unknown>> } |
      Array<Record<string, unknown>>
    >('v1.sessions.journal', { session_id: sessionId });
    const entries = Array.isArray(res)
      ? res
      : Array.isArray(res?.entries)
        ? res.entries
        : Array.isArray(res?.journal)
          ? res.journal
          : [];

    return entries
      .filter((j) => {
        const t = String(j.entry_type ?? j.role ?? '').toLowerCase();
        return t === 'user' || t === 'assistant' || t === 'user_message' || t === 'assistant_message';
      })
      .map((j, idx) => {
        const t = String(j.entry_type ?? j.role ?? '').toLowerCase();
        const isUser = t === 'user' || t === 'user_message';
        return {
          id: String(j.id ?? j.entry_id ?? `${sessionId}-${idx}`),
          role: isUser ? 'user' : 'assistant',
          author: isUser
            ? 'You'
            : j.author && String(j.author) !== 'Custos Kernel'
              ? String(j.author)
              : 'Custos',
          text: String(j.content ?? j.entry_data ?? ''),
          stepName: j.step_name ? String(j.step_name) : undefined,
          badge: j.badge ? String(j.badge) : undefined,
          createdAt: j.occurred_at ? String(j.occurred_at) : undefined,
        };
      });
  }

  async listSessionRuns(sessionId: string): Promise<SessionRunStep[]> {
    const res = await this.transport.call<Array<Record<string, unknown>>>(
      'v1.workflow.session_runs',
      { session_id: sessionId },
    );
    if (!Array.isArray(res)) return [];
    return res.map((r) => ({
      runId: String(r.run_id ?? r.id ?? ''),
      status: String(r.status ?? 'completed'),
      model: r.model ? String(r.model) : undefined,
      taskTitle: r.task_title ? String(r.task_title) : undefined,
      occurredAt: r.journal_occurred_at ? String(r.journal_occurred_at) : undefined,
    }));
  }

  async listModelCatalog(): Promise<MobileModelOption[]> {
    const [catRes, provRes, localRes, instRes] = await Promise.allSettled([
      this.transport.call<{ models?: Array<Record<string, unknown>> }>('v1.models.catalog', {}),
      this.transport.call<
        Array<Record<string, unknown>> | { providers?: Array<Record<string, unknown>> }
      >('v1.providers.list', {}),
      this.transport.call<{ models?: Array<Record<string, unknown>> }>('v1.local_models.list', {}),
      this.transport.call<{ instances?: Array<Record<string, unknown>> }>('v1.local_models.instances', {}),
    ]);
    const localOptions: MobileModelOption[] = [];
    const seenLocalPaths = new Set<string>();
    if (instRes.status === 'fulfilled' && Array.isArray(instRes.value?.instances)) {
      for (const inst of instRes.value.instances) {
        const path = String(inst.model_path ?? '');
        if (!path || seenLocalPaths.has(path)) continue;
        seenLocalPaths.add(path);
        localOptions.push({
          id: `native:${path}`,
          label: `${String(inst.model_name ?? path.split('/').pop() ?? path)} (In VRAM)`,
          provider: 'local',
        });
      }
    }
    if (localRes.status === 'fulfilled' && Array.isArray(localRes.value?.models)) {
      for (const m of localRes.value.models) {
        const path = String(m.file_path ?? '');
        if (!path || seenLocalPaths.has(path)) continue;
        seenLocalPaths.add(path);
        localOptions.push({
          id: `native:${path}`,
          label: `${String(m.model_name ?? m.file_name ?? path)} (GGUF)`,
          provider: 'local',
        });
      }
    }
    const list =
      catRes.status === 'fulfilled' && Array.isArray(catRes.value?.models)
        ? catRes.value.models
        : [];
    if (list.length === 0) return localOptions.slice(0, 30);

    const rawProviders =
      provRes.status === 'fulfilled'
        ? Array.isArray(provRes.value)
          ? provRes.value
          : Array.isArray(provRes.value?.providers)
            ? provRes.value.providers
            : []
        : [];

    const configuredTypes = new Set<string>();
    for (const p of rawProviders) {
      const st = String(p.service_type ?? '').trim().toLowerCase();
      const status = String(p.status ?? '').trim().toLowerCase();
      const masked =
        p.api_key_masked == null ? '' : String(p.api_key_masked).trim().toLowerCase();
      const hasKey =
        p.api_key_masked === undefined ? status !== '' : masked !== 'none' && masked !== '';
      if (st && status !== 'unconfigured' && (hasKey || st === 'local' || st === 'harness')) {
        configuredTypes.add(st);
      }
    }

    const mapped = list.map((m) => ({
      id: String(m.id ?? m.model_id ?? ''),
      label: String(m.label ?? m.display_name ?? m.name ?? m.id ?? ''),
      provider: String(m.provider_type ?? m.provider ?? 'cloud'),
    }));

    if (configuredTypes.size > 0) {
      return [...localOptions, ...mapped
        .filter((m) => {
          const prov = m.provider.trim().toLowerCase();
          return configuredTypes.has(prov) || prov === 'local' || prov === 'harness';
        })
        .sort((a, b) => {
          const aConf = configuredTypes.has(a.provider.trim().toLowerCase()) ? 0 : 1;
          const bConf = configuredTypes.has(b.provider.trim().toLowerCase()) ? 0 : 1;
          return aConf - bConf;
        })]
        .slice(0, 30);
    }

    return [...localOptions, ...mapped].slice(0, 30);
  }

  async seedHandoffContext(sessionId: string, contextText: string): Promise<void> {
    const trimmed = contextText.trim();
    if (!sessionId || !trimmed) return;
    await this.transport.call('v1.sessions.message', {
      session_id: sessionId,
      role: 'user',
      content: `[Handoff context from prior session]\n${trimmed}`,
    });
  }

  async createSession(workbench: MobileWorkbenchId, taskId?: string): Promise<string> {
    const res = await this.transport.call<{ id?: string; session_id?: string }>(
      'v1.sessions.create',
      { mode: 'assisted' },
    );
    const id = String(res.id ?? res.session_id ?? '');
    if (id) {
      const lens = workbench === 'copilot' ? 'assistant' : workbench;
      await this.transport.call('v1.sessions.open_in_lens', { session_id: id, lens }).catch(() => {});
      if (taskId) {
        await this.transport.call('v1.sessions.attach', { session_id: id, task_id: taskId }).catch(() => {});
      }
    }
    return id;
  }

  async deleteSession(sessionId: string): Promise<void> {
    await this.transport.call('v1.sessions.delete', { session_id: sessionId });
  }

  async sendMessage(params: {
    sessionId: string;
    prompt: string;
    workbench: MobileWorkbenchId;
    workspaceId?: string;
    taskId?: string;
    model?: string;
    reasoningEffort?: ReasoningEffort;
    planFirst?: boolean;
  }): Promise<{ runId?: string }> {
    const packId =
      params.workbench === 'coding'
        ? 'engineering'
        : params.workbench === 'copilot'
          ? 'assistant'
          : params.workbench;
    const effectivePrompt = params.planFirst
      ? `[Plan first before making edits]\n${params.prompt}`
      : params.prompt;

    // Ensure session has a canonical attached task_id before calling v1.workflow.start_run
    let taskId = params.taskId;
    if (!taskId) {
      const title = params.prompt.trim().split('\n')[0].slice(0, 60) || 'Mobile Session';
      const promoted = await this.transport
        .call<{ id?: string }>('v1.sessions.promote', {
          session_id: params.sessionId,
          contract: {
            name: title,
            pack_id: packId,
            description: title,
            required_capabilities: [],
            evidence_requirements: [],
          },
        })
        .catch(() => null);
      if (promoted?.id) {
        taskId = String(promoted.id);
      } else {
        const created = await this.transport.call<{ id?: string }>('v1.tasks.create', {
          title,
          contract: {
            name: title,
            pack_id: packId,
            description: title,
            required_capabilities: [],
            evidence_requirements: [],
          },
        });
        taskId = String(created.id ?? '');
        if (taskId) {
          await this.transport
            .call('v1.sessions.attach', { session_id: params.sessionId, task_id: taskId })
            .catch(() => {});
        }
      }
    }

    await this.transport.call('v1.sessions.message', {
      session_id: params.sessionId,
      role: 'user',
      content: effectivePrompt,
    });

    const res = await this.transport.call<{ run_id?: string; id?: string }>(
      'v1.workflow.start_run',
      {
        task_id: taskId,
        background: true,
        session_id: params.sessionId,
        prompt: effectivePrompt,
        ...(params.workspaceId ? { workspace_id: params.workspaceId } : {}),
        ...(params.model ? { model: params.model } : {}),
        ...(params.reasoningEffort ? { reasoning_effort: params.reasoningEffort } : {}),
      },
    );
    return { runId: res?.run_id ? String(res.run_id) : res?.id ? String(res.id) : undefined };
  }

  async steerActiveSession(sessionId: string, taskId: string | undefined, message: string): Promise<void> {
    if (taskId) {
      await this.transport.call('v1.bridge.steer', {
        session_id: sessionId,
        task_id: taskId,
        message,
      });
    } else {
      await this.transport.call('v1.sessions.message', {
        session_id: sessionId,
        role: 'user',
        content: message,
      });
    }
  }

  async cancelRun(runId: string): Promise<void> {
    await this.transport.call('v1.workflow.cancel_run', { run_id: runId });
  }

  async watchLiveRun(sessionId: string, runId: string, cursor = 0): Promise<Record<string, unknown>> {
    return this.transport.call<Record<string, unknown>>('v1.workflow.live_run', {
      session_id: sessionId,
      run_id: runId,
      cursor,
    });
  }

  async rewindSession(
    sessionId: string,
    turnIds: string[],
    opts: { dryRun?: boolean; force?: boolean } = {},
  ): Promise<Record<string, unknown>> {
    return this.transport.call<Record<string, unknown>>('v1.sessions.rewind', {
      session_id: sessionId,
      turn_ids: turnIds,
      dry_run: Boolean(opts.dryRun),
      force: Boolean(opts.force),
    });
  }
}
