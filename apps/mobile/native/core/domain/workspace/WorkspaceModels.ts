export interface WorkspaceSummary {
  id: string;
  name: string;
  rootPath: string;
  branch?: string;
}

export interface TaskItem {
  id: string;
  title: string;
  status: string;
  workbench?: string;
}

export interface AutomationJob {
  id: string;
  name: string;
  status: string;
  triggerKind: string;
  enabled: boolean;
}

export interface DaemonStatsSummary {
  tasksCount: number;
  pendingHooks: number;
  automationsCount: number;
}

