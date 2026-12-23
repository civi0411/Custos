import React from 'react';
import WorktreeIcon from '~icons/codicon/worktree';
import { Activity, BookOpen, Bot, FileCode, FileDiff, FileText, FlaskConical, FolderTree, Globe, ShieldCheck, Sparkles, Terminal, Layers, Server, Smartphone, ArrowRight, Send, Calendar, MessageSquare, CheckSquare, LayoutGrid, NotebookTabs, TrendingUp, ShieldAlert, Clock } from 'lucide-react';
import { getAgentBrandIcon } from '@/components/common/AgentIcons';
import { daemonClient } from '@/api/daemon_client';
import type { CapabilityDescriptor } from '@/types/domain';
import type { ResourceRef } from '@/types/canvas';

export type OrcaTabId =
  | 'unsupported'
  | 'tools'
  // Core Conversation & Peer Chat
  | 'conversation'
  | 'chat'
  | 'stage'
  // Tasks & Timeline
  | 'tasks'
  | 'task'
  // Coding
  | 'files'
  | 'activity'
  | 'terminal'
  | 'worktrees'
  | 'agents'
  | 'bots'
  | 'browser'
  | 'emulator'
  | 'fleet'
  // Research
  | 'literature'
  | 'findings'
  | 'lab'
  | 'knowledge'
  | 'artifacts'
  | 'synthesis'
  // Copilot
  | 'drafts'
  | 'outbox'
  | 'automations'
  | 'calendar'
  | 'notes'
  // Quant
  | 'alpha'
  | 'tearsheet'
  | 'risk_audit'
  | 'execution'
  // Backward compatibility aliases
  | 'changes'
  | 'kanban'
  | 'evidence'
  | 'dag'
  | 'claims'
  | 'experiments'
  | 'runs'
  | 'training'
  | 'notebook'
  | 'alphastudio'
  | 'riskaudit';

export interface OrcaTab {
  id: string;
  type?: OrcaTabId;
  title: string;
  url: string;
  agentId?: string;
  workspaceId?: string;
  sessionId?: string;
  taskId?: string;
  runId?: string;
  sourceId?: string;
  artifactId?: string;
  revision?: string;
  isPreview?: boolean;
  ref?: ResourceRef;
}

export function canonicalTabType(id: OrcaTabId): OrcaTabId {
  switch (id) {
    case 'chat': return 'conversation';
    case 'task':
    case 'kanban': return 'tasks';
    case 'claims': return 'findings';
    case 'notebook':
    case 'runs':
    case 'training':
    case 'knowledge':
    case 'experiments': return 'lab';
    case 'calendar': return 'automations';
    case 'alphastudio': return 'alpha';
    case 'riskaudit': return 'risk_audit';
    case 'dag':
    case 'activity':
    case 'worktrees':
    case 'fleet': return 'unsupported';
    case 'changes': return 'files';
    default: return id;
  }
}

export function getTabType(tab: OrcaTab | { id: string; type?: OrcaTabId }): OrcaTabId {
  const kind = tab.type || tab.id;
  return [...DEFAULT_RESOURCES.map(resource => resource.id), 'tools', 'chat', 'task', 'changes', 'kanban', 'evidence', 'dag', 'claims', 'experiments', 'runs', 'training', 'knowledge', 'notebook', 'calendar', 'activity', 'worktrees', 'fleet', 'alphastudio', 'riskaudit'].includes(kind)
    ? kind as OrcaTabId : 'unsupported';
}

/** A resource URL may prepare a draft, never execute a handoff. */
export function synthesisClaimFromUrl(value: string): string | undefined {
  try {
    const url = new URL(value);
    if (url.protocol !== 'custos:' || url.hostname !== 'synthesis') return undefined;
    const id = url.searchParams.get('claim');
    return id && id.length <= 128 && !/[\s\x00-\x1f]/.test(id) ? id : undefined;
  } catch { return undefined; }
}

/** Resource identity is scoped; tab IDs are presentation identities only. */
export function findScopedResourceTab(
  tabs: OrcaTab[],
  type: OrcaTabId,
  scope: Pick<OrcaTab, 'workspaceId' | 'sessionId' | 'taskId' | 'agentId'> & Partial<Pick<OrcaTab, 'sourceId' | 'artifactId' | 'url' | 'revision'>>
): OrcaTab | undefined {
  return tabs.find(tab => {
    if (getTabType(tab) !== type) return false;
    if (tab.workspaceId !== scope.workspaceId) return false;
    if (tab.sessionId !== scope.sessionId) return false;
    if (tab.taskId !== scope.taskId) return false;
    if (tab.agentId !== scope.agentId) return false;
    if (scope.sourceId !== undefined && tab.sourceId !== scope.sourceId) return false;
    if (scope.artifactId !== undefined && tab.artifactId !== scope.artifactId) return false;
    if (scope.url !== undefined && tab.url !== scope.url) return false;
    if (scope.revision !== undefined && tab.revision !== scope.revision) return false;
    return true;
  });
}

export interface ResourceTabsState {
  scopeKey?: string;
  tabs: OrcaTab[];
  activeTabId: string;
  setTabs: React.Dispatch<React.SetStateAction<OrcaTab[]>>;
  setActiveTabId: React.Dispatch<React.SetStateAction<string>>;
  splitTabId?: string | null;
  setSplitTabId?: React.Dispatch<React.SetStateAction<string | null>>;
  pendingSplit?: { tabId: string; nonce: number; ratio?: number } | null;
  requestSplitTab?: (tabId: string, ratio?: number) => void;
  splitRatio?: number;
  setSplitRatio?: React.Dispatch<React.SetStateAction<number>>;
  toggleSplitTab?: (tabId: string) => void;
  closeSplitTab?: () => void;
}

export type ResourceDefinition = {
  id: OrcaTabId;
  title: string;
  description: string;
  icon: React.ElementType;
  group: 'Copilot' | 'Engineering' | 'Research' | 'Shared' | 'Quant';
  status: 'available' | 'degraded' | 'unavailable';
  reason?: string;
  supportedOperations?: string[];
};

export const DEFAULT_RESOURCES: ResourceDefinition[] = [
  // Core Conversation
  {
    id: 'conversation',
    title: 'Chat',
    description: 'Agent conversation, steering and reasoning stream.',
    icon: MessageSquare,
    group: 'Shared',
    status: 'available',
  },
  {
    id: 'stage',
    title: 'Sovereign Stage',
    description: 'Live interactive deliverable preview, diff, and provenance.',
    icon: Sparkles,
    group: 'Shared',
    status: 'available',
  },
  {
    id: 'tasks',
    title: 'Tasks',
    description: 'Long-term task orchestration, criteria and outcomes.',
    icon: CheckSquare,
    group: 'Copilot',
    status: 'available',
  },
  // Coding Workbench
  {
    id: 'files',
    title: 'Code Editor',
    description: 'Code editor and file viewer for workspace files.',
    icon: FileCode,
    group: 'Engineering',
    status: 'available',
    supportedOperations: ['tree', 'read', 'write', 'diff', 'stage', 'discard'],
  },
  {
    id: 'terminal',
    title: 'Terminal',
    description: 'Command shell.',
    icon: Terminal,
    group: 'Engineering',
    status: 'available',
    supportedOperations: ['spawn', 'write', 'resize', 'read', 'terminate'],
  },
  {
    id: 'browser',
    title: 'Browser Preview',
    description: 'Web application preview.',
    icon: Globe,
    group: 'Shared',
    status: 'available',
  },
  {
    id: 'agents',
    title: 'Coding Agents',
    description: 'Start a native coding harness in a selected execution workspace.',
    icon: Bot,
    group: 'Engineering',
    status: 'available',
  },
  {
    id: 'emulator',
    title: 'Phone Simulator',
    description: 'Mobile viewport simulator with authentic hardware chassis.',
    icon: Smartphone,
    group: 'Shared',
    status: 'available',
  },
  {
    id: 'evidence',
    title: 'Evidence & Blame',
    description: 'Causal lineage, grounded claims, and verification receipts.',
    icon: ShieldCheck,
    group: 'Engineering',
    status: 'available',
  },

  // Research Workbench
  {
    id: 'literature',
    title: 'Sources',
    description: 'Papers & literature citations.',
    icon: BookOpen,
    group: 'Research',
    status: 'available',
  },
  {
    id: 'findings',
    title: 'Findings',
    description: 'Claims & inline evidence.',
    icon: ShieldCheck,
    group: 'Research',
    status: 'available',
  },
  {
    id: 'lab',
    title: 'Lab & Notebook',
    description: 'Interactive Python notebook, experiment runs, training, and methods.',
    icon: FlaskConical,
    group: 'Research',
    status: 'available',
    supportedOperations: ['cells.list', 'cells.save', 'execute', 'interrupt', 'reset'],
  },
  {
    id: 'artifacts',
    title: 'Artifacts',
    description: 'Generated plots & figures.',
    icon: FileCode,
    group: 'Research',
    status: 'available',
  },
  {
    id: 'synthesis',
    title: 'Synthesis & Handoff',
    description: 'Synthesize verified findings into coding specs and tasks.',
    icon: ArrowRight,
    group: 'Research',
    status: 'available',
    supportedOperations: ['synthesis.handoff.execute'],
  },

  // Copilot Workbench
  {
    id: 'drafts',
    title: 'Drafts',
    description: 'Communication & document drafts.',
    icon: FileText,
    group: 'Copilot',
    status: 'available',
    supportedOperations: ['drafts.list', 'drafts.save', 'drafts.delete'],
  },
  {
    id: 'outbox',
    title: 'Outbox',
    description: 'Recorded external actions and receipts.',
    icon: Send,
    group: 'Copilot',
    status: 'available',
    supportedOperations: ['outbox.list', 'outbox.approve', 'outbox.reject', 'outbox.dispatch'],
  },
  {
    id: 'automations',
    title: 'Automations',
    description: 'Scheduled routines, cron triggers, and webhooks.',
    icon: Clock,
    group: 'Copilot',
    status: 'available',
  },
  {
    id: 'notes',
    title: 'Notes',
    description: 'Session scratchpad & notes.',
    icon: FileCode,
    group: 'Copilot',
    status: 'available',
  },
  // Quant Workbench
  {
    id: 'alpha',
    title: 'Alpha Studio',
    description: 'IC/IR factor scan and alpha hypothesis discovery.',
    icon: TrendingUp,
    group: 'Quant',
    status: 'available',
  },
  {
    id: 'tearsheet',
    title: 'Tearsheet',
    description: 'Vectorized backtest equity curve and performance analytics.',
    icon: Activity,
    group: 'Quant',
    status: 'available',
  },
  {
    id: 'risk_audit',
    title: 'Risk Audit',
    description: 'Deflated Sharpe ratio and lookahead bias verification.',
    icon: ShieldAlert,
    group: 'Quant',
    status: 'available',
  },
  {
    id: 'execution',
    title: 'Execution',
    description: 'Algorithmic order ticket and execution simulation.',
    icon: Layers,
    group: 'Quant',
    status: 'available',
  },
];

export function workbenchResourceIds(mode: string, includeShared = true): OrcaTabId[] {
  const key = (mode === 'code' || mode === 'engineering')
    ? 'engineering'
    : (mode === 'research' || mode === 'quant')
      ? mode
      : 'copilot';
  const sets: Record<'engineering' | 'research' | 'quant' | 'copilot', { domain: OrcaTabId[]; shared: OrcaTabId[] }> = {
    engineering: { domain: ['files', 'terminal', 'agents', 'evidence'], shared: ['conversation', 'browser', 'emulator', 'notes'] },
    research: { domain: ['literature', 'findings', 'lab', 'artifacts', 'synthesis', 'terminal', 'files'], shared: ['conversation', 'notes'] },
    quant: { domain: ['alpha', 'tearsheet', 'risk_audit', 'execution', 'terminal', 'files'], shared: ['conversation', 'notes'] },
    copilot: { domain: ['drafts', 'outbox', 'automations'], shared: ['conversation', 'tasks', 'notes'] },
  };
  const spec = sets[key];
  return includeShared ? [...spec.domain, ...spec.shared] : [...spec.domain];
}

/** The daemon is authoritative for executable resources; native previews are host-scoped. */
export function resolveResources(
  capabilities: CapabilityDescriptor[],
  loaded: boolean,
  failed: boolean,
  _nativeHost = false
): ResourceDefinition[] {
  const aliases: Partial<Record<OrcaTabId, string>> = {
    activity: 'kanban',
    findings: 'claims',
    lab: 'experiments',
    training: 'knowledge',
  };

  return DEFAULT_RESOURCES.map((def) => {
    // Client-local presentation items that do not require daemon capabilities
    if (def.id === 'conversation' || def.id === 'stage' || def.id === 'bots' || def.id === 'emulator' || def.id === 'automations' || def.id === 'calendar' || def.id === 'alpha' || def.id === 'tearsheet' || def.id === 'risk_audit' || def.id === 'execution') {
      return { ...def, status: 'available', supportedOperations: [] };
    }
    if (!loaded || failed) {
      return {
        ...def,
        status: 'unavailable',
        reason: failed ? 'Cannot reach local service.' : 'Checking availability…',
        supportedOperations: [],
      };
    }
    const matched = capabilities.find(
      (capability) => (capability.resourceId ?? capability.resource_id) === (aliases[def.id] ?? def.id)
    );
    if (!matched) {
      return {
        ...def,
        status: 'unavailable',
        reason: 'This tool is not available in the current profile.',
        supportedOperations: [],
      };
    }
    return {
      ...def,
      status: matched.status.type,
      reason: 'reason' in matched.status ? matched.status.reason : undefined,
      supportedOperations: matched.supportedOperations ?? matched.supported_operations ?? [],
    };
  });
}

export const urlFor = (id: OrcaTabId) =>
  id === 'tools' ? 'custos://resources' : `custos://resource/${id}`;

const TAB_ICON_MAP: Partial<Record<OrcaTabId, React.ElementType>> = {
  conversation: MessageSquare, chat: MessageSquare,
  tasks: CheckSquare, task: CheckSquare, kanban: CheckSquare,
  tools: LayoutGrid, changes: FileDiff, activity: Activity,
  terminal: Terminal, worktrees: WorktreeIcon, bots: Bot,
  browser: Globe, emulator: Smartphone, fleet: Server, training: Server,
  literature: BookOpen, findings: ShieldCheck, evidence: ShieldCheck, claims: ShieldCheck,
  dag: Activity, runs: Activity, lab: FlaskConical, notebook: FlaskConical,
  knowledge: Layers, experiments: NotebookTabs, synthesis: ArrowRight,
  artifacts: FileCode, stage: Sparkles, drafts: Send, outbox: ShieldCheck,
  automations: Clock, calendar: Calendar, notes: FileText,
  alpha: TrendingUp, alphastudio: TrendingUp, tearsheet: Activity,
  risk_audit: ShieldAlert, riskaudit: ShieldAlert, execution: Layers,
};

export const getTabIcon = (
  type: OrcaTabId,
  active: boolean,
  tabOrAgentId?: OrcaTab | string,
) => {
  const cls = `size-3.5 shrink-0 ${active ? 'text-fg-editor' : 'text-fg-subtle'}`;
  const agentId = typeof tabOrAgentId === 'string' ? tabOrAgentId : tabOrAgentId?.agentId;
  const tab = typeof tabOrAgentId === 'object' ? tabOrAgentId : undefined;
  if (type === 'files') {
    if (tab?.url?.startsWith('custos://diff?')) return <FileDiff className={cls} />;
    if (tab?.url?.startsWith('custos://file?')) return <FileCode className={cls} />;
    return <FolderTree className={cls} />;
  }
  if (type === 'agents') {
    return agentId ? getAgentBrandIcon(agentId, 14, cls) : <Bot className={cls} />;
  }
  const Icon = TAB_ICON_MAP[type] ?? Globe;
  return <Icon className={cls} />;
};

export function useResourceCatalog(provided?: { resources: ResourceDefinition[]; retry: () => void }) {
  const [capabilities, setCapabilities] = React.useState<CapabilityDescriptor[]>([]);
  const [fetchFailed, setFetchFailed] = React.useState(false);
  const [capabilitiesLoaded, setCapabilitiesLoaded] = React.useState(false);
  const [capabilityAttempt, setCapabilityAttempt] = React.useState(0);

  React.useEffect(() => {
    if (provided) return;
    let isMounted = true;
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    setCapabilitiesLoaded(false);
    setFetchFailed(false);
    Promise.race([
      daemonClient.listCapabilities(),
      new Promise<CapabilityDescriptor[]>((_, reject) => {
        timeoutId = setTimeout(() => reject(new Error('Capability check timed out')), 10000);
      }),
    ])
      .then((caps) => {
        if (isMounted && Array.isArray(caps)) {
          setCapabilities(caps);
          setFetchFailed(false);
          setCapabilitiesLoaded(true);
        }
      })
      .catch((err) => {
        console.warn('Failed to load capability registry from daemon:', err);
        if (isMounted) {
          setFetchFailed(true);
          setCapabilitiesLoaded(true);
        }
      }).finally(() => { if (timeoutId) clearTimeout(timeoutId); });

    return () => {
      isMounted = false;
    };
  }, [capabilityAttempt, provided]);

  React.useEffect(() => {
    if (provided || !fetchFailed) return;
    const retryTimer = window.setTimeout(() => setCapabilityAttempt((attempt) => attempt + 1), 5000);
    return () => window.clearTimeout(retryTimer);
  }, [fetchFailed, provided]);

  const resources = React.useMemo(
    () => resolveResources(capabilities, capabilitiesLoaded, fetchFailed, '__TAURI_INTERNALS__' in window),
    [capabilities, capabilitiesLoaded, fetchFailed]
  );

  return provided || { resources, retry: () => setCapabilityAttempt(attempt => attempt + 1) };
}

export function releaseTabResources(tabId: string): void {
  try {
    const prefix = `custos.terminal.binding:[${JSON.stringify(tabId)},`;
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(prefix)) keys.push(k);
    }
    for (const k of keys) {
      const sessionId = localStorage.getItem(k);
      if (!sessionId) {
        localStorage.removeItem(k);
        continue;
      }
      void daemonClient.terminateTerminal(sessionId)
        .then(() => {
          localStorage.removeItem(k);
        })
        .catch((err) => {
          const msg = err instanceof Error ? err.message : String(err);
          if (/not found|unknown|closed|404/i.test(msg)) {
            localStorage.removeItem(k);
          }
        });
    }
  } catch { /* ignore storage errors */ }
}
