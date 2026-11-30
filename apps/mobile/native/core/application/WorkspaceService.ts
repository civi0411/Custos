import type { DaemonTransportPort } from '../domain/transport/TransportPorts';
import type {
  AutomationJob,
  DaemonStatsSummary,
  TaskItem,
  WorkspaceSummary,
} from '../domain/workspace/WorkspaceModels';

export class WorkspaceService {
  constructor(private readonly transport: DaemonTransportPort) {}

  async listWorkspaces(): Promise<WorkspaceSummary[]> {
    const res = await this.transport.call<{ workspaces?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>>(
      'v1.workspaces.list',
      {}
    );
    const arr = Array.isArray(res) ? res : Array.isArray(res?.workspaces) ? res.workspaces : [];
    return arr.map((w) => ({
      id: String(w.id ?? ''),
      name: String(w.name ?? w.root_path ?? w.id ?? 'Workspace'),
      rootPath: String(w.root_path ?? ''),
      branch: w.branch ? String(w.branch) : undefined,
    }));
  }

  async listTasks(): Promise<TaskItem[]> {
    const res = await this.transport.call<{ tasks?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>>(
      'v1.tasks.list',
      {}
    );
    const arr = Array.isArray(res) ? res : Array.isArray(res?.tasks) ? res.tasks : [];
    return arr.map((t) => ({
      id: String(t.id ?? ''),
      title: String(t.title ?? t.id ?? 'Task'),
      status: String(t.status ?? 'pending'),
      workbench: t.workbench ? String(t.workbench) : undefined,
    }));
  }

  async readDiff(workspaceId: string): Promise<string> {
    const res = await this.transport.call<{ diff?: string } | string>('v1.workspace.diff', {
      workspace_id: workspaceId,
    });
    if (typeof res === 'string') return res;
    return String(res?.diff ?? '');
  }
}

export class AutomationService {
  constructor(private readonly transport: DaemonTransportPort) {}

  async listJobs(): Promise<AutomationJob[]> {
    const arr = await this.transport.call<Array<Record<string, unknown>>>('v1.automation.jobs.list', {});
    if (!Array.isArray(arr)) return [];
    return arr.map((j) => {
      const status = String(j.status ?? 'pending');
      return {
        id: String(j.id ?? ''),
        name: String(j.name ?? j.id ?? 'Job'),
        status,
        triggerKind: String((j.trigger as { kind?: string } | undefined)?.kind ?? 'manual'),
        enabled: status.toLowerCase() !== 'cancelled',
      };
    });
  }

  async toggleJob(jobId: string, enabled: boolean): Promise<void> {
    await this.transport.call('v1.automation.jobs.toggle', { job_id: jobId, enabled });
  }

  async runJobNow(jobId: string): Promise<void> {
    await this.transport.call('v1.automation.jobs.run', { job_id: jobId });
  }
}

export class TelemetryService {
  constructor(private readonly transport: DaemonTransportPort) {}

  async getStatsSummary(): Promise<DaemonStatsSummary> {
    const res = await this.transport.call<Record<string, unknown>>('v1.stats.summary', {});
    return {
      tasksCount: Number(res?.tasks_count ?? 0),
      pendingHooks: Number(res?.pending_hooks ?? 0),
      automationsCount: Number(res?.automations_count ?? 0),
    };
  }
}

