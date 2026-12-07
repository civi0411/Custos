import { normalizeWorkbenchId, type MobileWorkbenchId } from '../domain/CustosThemeTokens';
import type { MobileTask, MobileWorkspace } from '../domain/MobileModels';
import type { DaemonTransportPort } from '../domain/TransportPorts';

const PINNED_KEY = 'custos.mobile.pinned_workspaces.v2';

export class WorkPulseService {
  constructor(private readonly transport: DaemonTransportPort) {}

  readPinnedIds(): Set<string> {
    try {
      if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
        const raw = globalThis.localStorage.getItem(PINNED_KEY);
        if (raw) return new Set(JSON.parse(raw) as string[]);
      }
    } catch {}
    return new Set();
  }

  togglePinWorkspace(workspaceId: string): boolean {
    const set = this.readPinnedIds();
    const nextPinned = !set.has(workspaceId);
    if (nextPinned) set.add(workspaceId);
    else set.delete(workspaceId);
    try {
      if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
        globalThis.localStorage.setItem(PINNED_KEY, JSON.stringify([...set]));
      }
    } catch {}
    return nextPinned;
  }

  async listWorkspaces(): Promise<MobileWorkspace[]> {
    const res = await this.transport.call<
      { workspaces?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>
    >('v1.workspaces.list', {});
    const list = Array.isArray(res) ? res : Array.isArray(res?.workspaces) ? res.workspaces : [];
    const pinned = this.readPinnedIds();
    const seen = new Set<string>();

    return list
      .filter((w) => {
        const s = typeof w.status === 'string' ? w.status.toLowerCase() : 'active';
        if (s === 'archived' || s === 'failed') return false;
        const normPath = String(w.path ?? '').trim().replace(/\/+$/, '');
        const key = normPath || `${String(w.name ?? '')}:${String(w.branch ?? w.git_branch ?? 'main')}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map((w) => {
        const fullPath = String(w.path ?? '');
        const segs = fullPath.split('/').filter(Boolean);
        const fallbackName = segs[segs.length - 1] || String(w.id ?? 'Workspace');
        const id = String(w.id ?? '');
        return {
          id,
          name: String(w.name ?? fallbackName),
          projectName: String(w.project_name ?? w.repo_name ?? fallbackName),
          branch: String(w.branch ?? w.git_branch ?? 'main'),
          path: fullPath,
          status: typeof w.status === 'string' ? w.status : 'active',
          isPrimary: Boolean(w.is_primary ?? true),
          isPinned: pinned.has(id),
        };
      })
      .sort((a, b) => (a.isPinned === b.isPinned ? 0 : a.isPinned ? -1 : 1));
  }

  async listTasks(): Promise<MobileTask[]> {
    const res = await this.transport.call<
      { tasks?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>
    >('v1.tasks.list', {});
    const list = Array.isArray(res) ? res : Array.isArray(res?.tasks) ? res.tasks : [];
    return list
      .filter((t) => {
        const meta =
          t.metadata && typeof t.metadata === 'object'
            ? (t.metadata as Record<string, unknown>)
            : {};
        if (meta.turn_task || meta.kind === 'conversation_chat_turn' || meta.persona_id) {
          return false;
        }
        const title = String(t.title ?? '');
        return (
          !/^\[(Boss\b|Room:|Morning\b|Alpha\b|Deep\b|PR\b|Source QA\b|Personal QA\b)/i.test(title) &&
          !/^Delegated to\s+/i.test(title)
        );
      })
      .map((t) => {
        const contract =
          t.contract && typeof t.contract === 'object'
            ? (t.contract as Record<string, unknown>)
            : {};
        const meta =
          t.metadata && typeof t.metadata === 'object'
            ? (t.metadata as Record<string, unknown>)
            : {};
        return {
          id: String(t.id ?? ''),
          title: String(t.title ?? 'Untitled task'),
          description: String(contract.description ?? ''),
          status: String(t.status ?? 'draft'),
          workbench: normalizeWorkbenchId(String(contract.pack_id ?? meta.pack_id ?? 'copilot')),
          workspaceId: meta.workspace_id ? String(meta.workspace_id) : undefined,
          updatedAt: t.updated_at ? String(t.updated_at) : undefined,
        };
      });
  }

  async createTask(input: {
    title: string;
    description?: string;
    workbench: MobileWorkbenchId;
    workspaceId?: string;
  }): Promise<string> {
    const packId =
      input.workbench === 'coding'
        ? 'engineering'
        : input.workbench === 'copilot'
          ? 'assistant'
          : input.workbench;
    const res = await this.transport.call<{ id?: string }>('v1.tasks.create', {
      title: input.title.trim(),
      contract: {
        name: input.title.trim(),
        pack_id: packId,
        description: input.description?.trim() || '',
        required_capabilities: [],
        evidence_requirements: [],
      },
      ...(input.workspaceId ? { metadata: { workspace_id: input.workspaceId } } : {}),
    });
    return String(res.id ?? '');
  }

  async completeTask(taskId: string, currentStatus?: string): Promise<void> {
    let status = currentStatus?.trim().toLowerCase();
    if (!status) {
      const task = await this.transport
        .call<{ status?: string }>('v1.tasks.get', { task_id: taskId })
        .catch(() => null);
      status = String(task?.status ?? 'draft').toLowerCase();
    }
    if (status === 'succeeded' || status === 'completed') return;
    if (status === 'draft') {
      await this.transport.call('v1.tasks.advance', {
        task_id: taskId,
        target_status: 'queued',
      });
      status = 'queued';
    }
    if (status === 'queued' || status === 'blocked') {
      await this.transport.call('v1.tasks.advance', {
        task_id: taskId,
        target_status: 'running',
      });
    }
    await this.transport.call('v1.tasks.complete', {
      task_id: taskId,
      summary: 'Completed from Custos Mobile',
      evidence_claims: [],
    });
  }

  async advanceTaskStatus(
    taskId: string,
    targetStatus: string,
    currentStatus?: string,
  ): Promise<void> {
    const normalized = targetStatus.trim().toLowerCase();
    if (normalized === 'completed' || normalized === 'succeeded') {
      await this.completeTask(taskId, currentStatus);
      return;
    }
    await this.transport.call('v1.tasks.advance', {
      task_id: taskId,
      target_status: normalized,
    });
  }

  async deleteTask(taskId: string): Promise<void> {
    await this.transport.call('v1.tasks.delete', { task_id: taskId });
  }
}
