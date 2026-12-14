import type React from 'react';
import {
  Activity,
  BookOpen,
  FileDiff,
  FileText,
  FolderTree,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import type { ActiveWorkbench } from '@/types/workbench';
import type { OrcaTabId } from '@/components/workbenches/workbenchResources';

export interface CockpitPresetDescriptor {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly tabs: readonly OrcaTabId[];
  readonly layout: 'review' | 'columns';
}

export type RightSidebarTab =
  | 'stage'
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
  /** Primary surfaces shown in section 1 of the '+' Quick Launch menu. */
  readonly primaryTabTypes: readonly OrcaTabId[];
  /** Secondary workspace tools shown in section 2 of the '+' Quick Launch menu. */
  readonly toolTabTypes: readonly OrcaTabId[];
  /** Strictly domain-owned tab types (opening from another workbench auto-switches here). */
  readonly ownedTabTypes: readonly string[];
  /** Panes that render an internal master-detail list (used by Single-List Spatial Budget). */
  readonly masterListTabTypes: readonly string[];
  readonly inspectorTabs: readonly InspectorTabDescriptor[];
  readonly cockpitPresets?: readonly CockpitPresetDescriptor[];
}

const BOT_INSPECTOR_TABS: readonly InspectorTabDescriptor[] = [
  { id: 'bot_activity', label: 'Command', icon: Activity, title: 'Needs you, active items & triage' },
  { id: 'stage', label: 'Stage', icon: Sparkles, title: 'Sovereign Stage (Artifacts & Deliverables)' },
  { id: 'bot_scope', label: 'Scope', icon: ShieldCheck, title: 'Capabilities, proofs & isolated memory' },
];

export const MULTI_INSTANCE_TAB_TYPES: ReadonlySet<string> = new Set([
  'terminal',
  'browser',
  'emulator',
  'agents',
  'conversation',
  'files',
]);

export const SESSION_INDEPENDENT_TAB_TYPES: ReadonlySet<string> = new Set([
  'notes',
  'tasks',
  'drafts',
  'outbox',
  'automations',
  'calendar',
  'contacts',
  'evidence',
]);

class WorkbenchRegistry {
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

  /** Returns the owning workbench for domain-specific tabs, or null for shared tabs (chat, files, terminal, etc.). */
  resolveOwnerForTab(tabType?: string): ActiveWorkbench | null {
    if (!tabType) return null;
    return this.tabOwnerIndex.get(tabType) ?? null;
  }

  /** Checks whether a canonical tab type is permitted inside the given workbench's screen tab bar. */
  isTabAllowed(mode: string | undefined, tabType?: string): boolean {
    if (!tabType) return false;
    if (tabType === 'conversation' || tabType === 'chat' || tabType === 'stage' || tabType === 'bots') return true;
    const desc = this.resolve(mode);
    return (
      desc.primaryTabTypes.includes(tabType as OrcaTabId) ||
      desc.toolTabTypes.includes(tabType as OrcaTabId) ||
      desc.ownedTabTypes.includes(tabType)
    );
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
      description: 'Start a conversation or open Tasks, Notes, Drafts or Automations with + above.',
    },
    defaultDeskResources: ['tasks', 'drafts'],
    primaryTabTypes: ['conversation', 'tasks', 'notes', 'drafts'],
    toolTabTypes: ['outbox', 'automations'],
    ownedTabTypes: ['tasks', 'task', 'kanban', 'drafts', 'outbox', 'automations', 'connections', 'contacts', 'calendar'],
    masterListTabTypes: ['notes', 'drafts', 'outbox', 'tasks'],
    inspectorTabs: [
      { id: 'inbox', label: 'Inbox', icon: ShieldCheck, title: 'Unified Action Inbox (Approvals, Outbox & Memory)' },
      { id: 'stage', label: 'Stage', icon: Sparkles, title: 'Sovereign Stage (Artifacts & Deliverables)' },
      { id: 'vault', label: 'Vault', icon: FileText, title: 'Notes, drafts, personal memory & active grants' },
      { id: 'files', label: 'Files', icon: FolderTree, title: 'Files in the linked workspace' },
      { id: 'bot_activity', label: 'Team', icon: Users, title: 'Assigned Bots, escalations & deliverables' },
    ],
    cockpitPresets: [
      {
        id: 'copilot-writing',
        label: 'Writing Cockpit (60/40)',
        description: 'Draft editor + peer Co-Pilot review split',
        tabs: ['drafts', 'conversation'],
        layout: 'review',
      },
      {
        id: 'copilot-dispatch',
        label: 'Outbox & Tasks Desk',
        description: 'Outbox gate + Tasks + Co-Pilot',
        tabs: ['outbox', 'tasks', 'conversation'],
        layout: 'review',
      },
    ],
  })
  .register({
    id: 'engineering',
    aliases: ['code', 'coding'],
    label: 'Coding',
    taskPackId: 'code',
    emptyState: {
      title: 'Coding workspace',
      description: 'Launch a Coding Agent, Terminal, Code Editor, or Browser Preview with + above.',
    },
    defaultDeskResources: ['terminal', 'files'],
    primaryTabTypes: ['conversation', 'terminal', 'files', 'browser'],
    toolTabTypes: ['emulator'],
    ownedTabTypes: ['changes', 'checks', 'worktrees', 'agents', 'activity', 'dag', 'evidence'],
    masterListTabTypes: ['activity', 'fleet'],
    inspectorTabs: [
      { id: 'changes', label: 'Changes', icon: FileDiff, title: 'Staged, working changes & commit' },
      { id: 'stage', label: 'Stage', icon: Sparkles, title: 'Sovereign Stage (Artifacts & Deliverables)' },
      { id: 'files', label: 'Files', icon: FolderTree, title: 'Repository file explorer' },
      { id: 'checks', label: 'PRs & CI', icon: ShieldCheck, title: 'Pull requests, issues, CI runs & verification checks' },
      { id: 'bot_activity', label: 'Team', icon: Users, title: 'Assigned Bots, escalations & deliverables' },
    ],
    cockpitPresets: [
      {
        id: 'coding-review',
        label: 'Code Review (60/40)',
        description: 'Files & Diff + Coding Co-Pilot + Terminal',
        tabs: ['files', 'conversation', 'terminal'],
        layout: 'review',
      },
      {
        id: 'coding-live',
        label: 'Live Dev Preview',
        description: 'Browser Preview + Files + Co-Pilot',
        tabs: ['browser', 'files', 'conversation'],
        layout: 'review',
      },
    ],
  })
  .register({
    id: 'research',
    aliases: [],
    label: 'Research',
    taskPackId: 'research',
    emptyState: {
      title: 'Research workspace',
      description: 'Open Lab, Sources, Findings or Synthesis with + above, or ask the Research agent.',
    },
    defaultDeskResources: ['lab', 'literature'],
    primaryTabTypes: ['conversation', 'lab', 'literature', 'findings', 'synthesis'],
    toolTabTypes: ['artifacts', 'terminal', 'files'],
    ownedTabTypes: ['literature', 'findings', 'lab', 'knowledge', 'artifacts', 'synthesis', 'claims', 'experiments', 'runs', 'training', 'notebook'],
    masterListTabTypes: ['literature', 'findings', 'artifacts', 'synthesis', 'knowledge'],
    inspectorTabs: [
      { id: 'library', label: 'Study', icon: BookOpen, title: 'Research sources, citations & claims' },
      { id: 'stage', label: 'Stage', icon: Sparkles, title: 'Sovereign Stage (Artifacts & Deliverables)' },
      { id: 'files', label: 'Files', icon: FolderTree, title: 'Files in the linked study workspace' },
      { id: 'bot_activity', label: 'Team', icon: Users, title: 'Assigned Bots, escalations & deliverables' },
    ],
    cockpitPresets: [
      {
        id: 'research-reading',
        label: 'Literature Synthesis (60/40)',
        description: 'Paper Reader + Peer Chat',
        tabs: ['literature', 'conversation'],
        layout: 'review',
      },
      {
        id: 'research-lab',
        label: 'Lab + Findings Cockpit',
        description: 'Notebook & Experiments + Findings + Peer Chat',
        tabs: ['lab', 'findings', 'conversation'],
        layout: 'review',
      },
      {
        id: 'research-publish',
        label: 'Publish & Reproduce',
        description: 'Artifacts + Synthesis + Peer Chat',
        tabs: ['artifacts', 'synthesis', 'conversation'],
        layout: 'review',
      },
    ],
  })
  .register({
    id: 'quant',
    aliases: [],
    label: 'Quant',
    taskPackId: 'quant',
    emptyState: {
      title: 'Quant workspace',
      description: 'Open Alpha Studio, Tearsheet, Risk Audit or Execution with + above.',
    },
    defaultDeskResources: ['alpha', 'tearsheet'],
    primaryTabTypes: ['conversation', 'alpha', 'tearsheet', 'risk_audit', 'execution'],
    toolTabTypes: ['terminal', 'files'],
    ownedTabTypes: ['alpha', 'tearsheet', 'risk_audit', 'execution', 'alphastudio', 'riskaudit'],
    masterListTabTypes: ['alpha'],
    inspectorTabs: [
      { id: 'live_risk', label: 'Live Risk', icon: ShieldAlert, title: 'Open orders, positions & risk controls' },
      { id: 'stage', label: 'Stage', icon: Sparkles, title: 'Sovereign Stage (Artifacts & Deliverables)' },
      { id: 'files', label: 'Files', icon: FolderTree, title: 'Files in the linked strategy workspace' },
      { id: 'bot_activity', label: 'Team', icon: Users, title: 'Assigned Bots, escalations & deliverables' },
    ],
    cockpitPresets: [
      {
        id: 'quant-alpha',
        label: 'Alpha Loop (60/40)',
        description: 'Alpha Studio + Tearsheet + Peer Co-Pilot',
        tabs: ['alpha', 'tearsheet', 'conversation'],
        layout: 'review',
      },
      {
        id: 'quant-exec',
        label: 'Execution Desk',
        description: 'K-line Execution + Risk Audit + Peer Co-Pilot',
        tabs: ['execution', 'risk_audit', 'conversation'],
        layout: 'review',
      },
    ],
  });
