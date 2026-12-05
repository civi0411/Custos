import type React from 'react';
import {
  Activity,
  BookOpen,
  FileDiff,
  FileText,
  FolderTree,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type { ActiveWorkbench } from '@/types/workbench';
import type { OrcaTabId } from '@/components/workbenches/workbenchResources';

export type RightSidebarTab =
  | 'changes'
  | 'files'
  | 'checks'
  | 'library'
  | 'claims'
  | 'inbox'
  | 'vault'
  | 'live_risk'
  | 'bot_activity'
  | 'bot_scope';

export interface InspectorTabDescriptor {
  id: RightSidebarTab;
  label: string;
  icon: React.ElementType;
  title: string;
}

export interface WorkbenchModuleDescriptor {
  readonly id: ActiveWorkbench;
  readonly aliases: readonly string[];
  readonly label: string;
  readonly taskPackId: 'code' | 'research' | 'quant' | 'copilot';
  readonly emptyState: { readonly title: string; readonly description: string };
  readonly defaultDeskResources: readonly OrcaTabId[];
  readonly ownedTabTypes: readonly string[];
  /** Panes that render an internal master-detail list (used by Single-List Spatial Budget). */
  readonly masterListTabTypes: readonly string[];
  readonly inspectorTabs: readonly InspectorTabDescriptor[];
}

const BOT_INSPECTOR_TABS: readonly InspectorTabDescriptor[] = [
  { id: 'bot_activity', label: 'Command', icon: Activity, title: 'Needs you, active items & triage' },
  { id: 'bot_scope', label: 'Scope', icon: ShieldCheck, title: 'Capabilities, proofs & isolated memory' },
];

export class WorkbenchRegistry {
  private readonly modules = new Map<ActiveWorkbench, WorkbenchModuleDescriptor>();
  private readonly aliasIndex = new Map<string, ActiveWorkbench>();
  private readonly tabOwnerIndex = new Map<string, ActiveWorkbench>();
  private readonly masterListTabs = new Set<string>();

  register(descriptor: WorkbenchModuleDescriptor): this {
    this.modules.set(descriptor.id, descriptor);
    this.aliasIndex.set(descriptor.id, descriptor.id);
    for (const alias of descriptor.aliases) {
      this.aliasIndex.set(alias, descriptor.id);
    }
    for (const tabType of descriptor.ownedTabTypes) {
      this.tabOwnerIndex.set(tabType, descriptor.id);
    }
    for (const listTab of descriptor.masterListTabTypes) {
      this.masterListTabs.add(listTab);
    }
    return this;
  }

  resolve(mode?: string): WorkbenchModuleDescriptor {
    const normalized = mode ? this.aliasIndex.get(mode) : undefined;
    return this.modules.get(normalized ?? 'copilot')!;
  }

  resolveByTabType(tabType?: string): WorkbenchModuleDescriptor {
    const owner = tabType ? this.tabOwnerIndex.get(tabType) : undefined;
    return this.modules.get(owner ?? 'copilot')!;
  }

  getInspectorTabs(mode?: string, isBotContext = false): InspectorTabDescriptor[] {
    if (isBotContext) return [...BOT_INSPECTOR_TABS];
    return [...this.resolve(mode).inspectorTabs];
  }

  hasMasterList(tabType?: string): boolean {
    return Boolean(tabType && this.masterListTabs.has(tabType));
  }

  listAll(): WorkbenchModuleDescriptor[] {
    return Array.from(this.modules.values());
  }
}

export const workbenchRegistry = new WorkbenchRegistry()
  .register({
    id: 'copilot',
    aliases: ['chat', 'assistant'],
    label: 'Copilot',
    taskPackId: 'copilot',
    emptyState: {
      title: 'Copilot workspace',
      description: 'Start a conversation or open Tasks, Drafts, Notes or Outbox with + above.',
    },
    defaultDeskResources: ['tasks', 'drafts'],
    ownedTabTypes: ['drafts', 'outbox', 'automations', 'connections', 'contacts', 'calendar', 'notes', 'conversation', 'chat', 'tasks', 'task'],
    masterListTabTypes: ['notes', 'drafts', 'outbox', 'tasks'],
    inspectorTabs: [
      { id: 'inbox', label: 'Inbox', icon: ShieldCheck, title: 'Unified Action Inbox (Approvals, Outbox & Memory)' },
      { id: 'vault', label: 'Vault', icon: FileText, title: 'Notes, drafts, personal memory & active grants' },
      { id: 'files', label: 'Files', icon: FolderTree, title: 'Files in the linked workspace' },
    ],
  })
  .register({
    id: 'engineering',
    aliases: ['code', 'coding'],
    label: 'Coding',
    taskPackId: 'code',
    emptyState: {
      title: 'Coding workspace',
      description: 'Open Files or Terminal with + above, or start a conversation to direct work in the selected worktree.',
    },
    defaultDeskResources: ['terminal', 'files'],
    ownedTabTypes: ['files', 'changes', 'checks', 'evidence', 'terminal', 'worktrees', 'agents', 'fleet', 'activity', 'dag'],
    masterListTabTypes: ['activity', 'evidence', 'fleet'],
    inspectorTabs: [
      { id: 'changes', label: 'Changes', icon: FileDiff, title: 'Staged, working changes & commit' },
      { id: 'files', label: 'Files', icon: FolderTree, title: 'Repository file explorer' },
    ],
  })
  .register({
    id: 'research',
    aliases: [],
    label: 'Research',
    taskPackId: 'research',
    emptyState: {
      title: 'Research workspace',
      description: 'Open Sources, Notebook, Findings or Artifacts with + above. Start a conversation when you need an agent to help examine the study.',
    },
    defaultDeskResources: ['lab', 'literature'],
    ownedTabTypes: ['literature', 'findings', 'lab', 'knowledge', 'artifacts', 'synthesis', 'claims', 'experiments', 'runs', 'training', 'notebook'],
    masterListTabTypes: ['literature', 'findings', 'artifacts', 'synthesis', 'knowledge'],
    inspectorTabs: [
      { id: 'library', label: 'Study', icon: BookOpen, title: 'Research sources, citations & claims' },
      { id: 'files', label: 'Files', icon: FolderTree, title: 'Files in the linked study workspace' },
    ],
  })
  .register({
    id: 'quant',
    aliases: [],
    label: 'Quant',
    taskPackId: 'quant',
    emptyState: {
      title: 'Quant workspace',
      description: 'Open Alpha Studio, Tearsheet, Risk Audit or Execution with + above. Keep strategy research and its evidence in the main canvas.',
    },
    defaultDeskResources: ['alpha', 'tearsheet'],
    ownedTabTypes: ['alpha', 'tearsheet', 'risk_audit', 'execution', 'alphastudio', 'riskaudit'],
    masterListTabTypes: ['alpha'],
    inspectorTabs: [
      { id: 'live_risk', label: 'Live Risk', icon: ShieldAlert, title: 'Open orders, positions & risk controls' },
      { id: 'files', label: 'Files', icon: FolderTree, title: 'Files in the linked strategy workspace' },
    ],
  });
