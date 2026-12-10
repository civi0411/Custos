import type { MobileWorkbenchId } from './CustosThemeTokens';

export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error';

export type ReasoningEffort = 'low' | 'medium' | 'high';
export type AutonomyMode = 'ask' | 'auto_safe' | 'full';

export interface HostRecord {
  id: string;
  name: string;
  endpoint: string;
  deviceId: string;
  deviceToken: string;
  authorityEpoch: number;
  isLocal: boolean;
  lastConnectedAt: number;
}

export interface ParsedPairingUri {
  endpoint: string;
  ticket: string;
  hostId?: string;
  publicKeyHex?: string;
  epoch?: number;
}

export interface PermissionPrompt {
  requestId: string;
  toolName: string;
  commandPreview: string;
  sessionId?: string;
  workspaceId?: string;
}

export interface PersonaQuestionOption {
  id: string;
  label: string;
  recommended?: boolean;
}

export interface PersonaInboxItem {
  id: string;
  personaId: string;
  personaName: string;
  bucket: 'needs_you' | 'working' | 'up_next' | 'handled';
  kind: string;
  title: string;
  body: string;
  questionPrompt?: string;
  options: PersonaQuestionOption[];
  workspaceId?: string;
  runId?: string;
  createdAt?: string;
}

export interface OutboxApproval {
  id: string;
  title: string;
  recipient: string;
  payloadSummary: string;
  payloadDigest?: string;
  status: string;
}

export interface MemoryProposal {
  proposalId: string;
  subject: string;
  predicate: string;
  object: string;
  confidence?: number;
}

export interface MemoryFactItem {
  id: string;
  subject: string;
  predicate: string;
  object: string;
  content: string;
}

export interface TriageSnapshot {
  permissions: PermissionPrompt[];
  personaItems: PersonaInboxItem[];
  outboxItems: OutboxApproval[];
  memoryProposals: MemoryProposal[];
  quantEnabled: boolean;
  pendingTotal: number;
}

export interface MobilePersona {
  id: string;
  name: string;
  roleTitle: string;
  roleTier: 'boss' | 'specialist';
  workbench: MobileWorkbenchId;
  enabled: boolean;
  preferredModel?: string;
  needsYouCount?: number;
  workingCount?: number;
  avatar?: { mascot?: string | null; color?: string | null; outfit?: string | null } | null;
}

export interface PersonaThread {
  id: string;
  personaId: string;
  title: string;
  isHome: boolean;
  activeSessionId?: string;
  workspaceId?: string;
  needsYouCount: number;
  activeWorkerCount: number;
  updatedAt?: string;
}

export interface ThreadMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  author: string;
  text: string;
  stepName?: string;
  badge?: string;
  createdAt?: string;
}

export interface MobileGroupRoom {
  id: string;
  name: string;
  memberIds: string[];
  workbench: MobileWorkbenchId;
  updatedAt?: string;
}

export type SessionUrgencyBucket = 'needs_you' | 'working' | 'done';

export interface MobileSessionSummary {
  id: string;
  title: string;
  workbench: MobileWorkbenchId;
  workspaceId?: string;
  taskId?: string;
  taskTitle?: string;
  taskStatus?: string;
  activeRunId?: string;
  urgency: SessionUrgencyBucket;
  preview: string;
  model?: string;
  updatedAt?: string;
  messageCount?: number;
  isUntouchedEmpty?: boolean;
}

export interface BlackboardArtifactSummary {
  id: string;
  kind: string;
  title: string;
  summary: string;
  content?: string;
  authorPersonaId?: string;
  createdAt?: string;
}

export interface MobileFileSearchMatch {
  path: string;
  line: number;
  text: string;
}

export interface SessionRunStep {
  runId: string;
  status: string;
  model?: string;
  taskTitle?: string;
  occurredAt?: string;
}

export interface MobileModelOption {
  id: string;
  label: string;
  provider: string;
}

export interface MobileWorkspace {
  id: string;
  name: string;
  projectName: string;
  branch: string;
  path: string;
  status: string;
  isPrimary: boolean;
  isPinned?: boolean;
  repoPath?: string;
  githubRepo?: string;
  kindType?: 'git' | 'folder' | 'remote_ssh';
  dirtyFileCount?: number;
}

export interface HostWorkspaceLiveStats {
  workspaceId: string;
  liveTerminalCount: number;
  activeSessionCount: number;
  needsYouSessionCount: number;
  dirtyCount?: number;
  additions?: number;
  deletions?: number;
}

export interface MobileWorkspaceGroup {
  repoKey: string;
  repoLabel: string;
  githubRepo?: string;
  workspaces: MobileWorkspace[];
}

export interface ParsedGitHubTarget {
  owner: string;
  repo: string;
  slug: string;
  kind: 'repo' | 'pr' | 'issue';
  number?: number;
}

export interface MobileDiffFile {
  path: string;
  oldPath?: string | null;
  status: string;
  isStaged: boolean;
  additions: number;
  deletions: number;
  hunks?: string;
}

export interface GitCommitSummary {
  oid: string;
  author: string;
  time: string;
  subject: string;
}

export interface WorkspaceSourceControlState {
  branch: string;
  headHash?: string | null;
  tracking?: string;
  commits: GitCommitSummary[];
  staged: MobileDiffFile[];
  unstaged: MobileDiffFile[];
  totalAdditions: number;
  totalDeletions: number;
  isClean: boolean;
}

export interface MobileFileEntry {
  name: string;
  path: string;
  isDir: boolean;
  size?: number;
}

export interface MobileTerminalSession {
  id: string;
  workspaceId?: string;
  title: string;
  cwd?: string;
  alive: boolean;
}

export interface MobileTask {
  id: string;
  title: string;
  description: string;
  status: string;
  workbench: MobileWorkbenchId;
  workspaceId?: string;
  updatedAt?: string;
}

export interface MobileMcpServer {
  prefix: string;
  name: string;
  transport: string;
  enabled: boolean;
  toolCount: number;
}

export interface ProviderUsageEntry {
  provider: string;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  quotaPercent?: number | null;
}

export interface QuantStrategySummary {
  id: string;
  name: string;
  status: string;
  pbo?: number;
}

export interface QuantPositionSummary {
  symbol: string;
  qty: number;
  side: string;
  unrealizedPnl?: number;
}

export interface QuantOrderSummary {
  id: string;
  symbol: string;
  direction: string;
  qty: number;
  status: string;
}

export interface ResearchClaimSummary {
  id: string;
  statement: string;
  status: string;
  confidence?: number;
}

export interface ResearchAttemptSummary {
  attemptId: string;
  backend: string;
  state: string;
}

export interface AssistantDraftSummary {
  id: string;
  title: string;
  kind: string;
  content: string;
}

export interface MobileAutomationJob {
  id: string;
  name: string;
  schedule: string;
  enabled: boolean;
  lastRunAt?: string;
}

export interface OpsAndDomainSnapshot {
  quantEnabled: boolean;
  quantStrategies: QuantStrategySummary[];
  quantPositions: QuantPositionSummary[];
  quantOrders: QuantOrderSummary[];
  researchClaims: ResearchClaimSummary[];
  researchAttempts: ResearchAttemptSummary[];
  assistantDrafts: AssistantDraftSummary[];
  automations: MobileAutomationJob[];
  mcpServers: MobileMcpServer[];
  providerUsage: ProviderUsageEntry[];
}

export interface HostVaultPort {
  listHosts(): Promise<HostRecord[]>;
  saveHost(host: HostRecord): Promise<void>;
  removeHost(hostId: string): Promise<void>;
  getActiveHostId(): Promise<string | null>;
  setActiveHostId(hostId: string | null): Promise<void>;
  getTheme(): Promise<'dark' | 'light'>;
  setTheme(mode: 'dark' | 'light'): Promise<void>;
}
