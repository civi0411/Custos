export type WorkbenchId = 'coding' | 'research' | 'assistant' | 'quant';

export interface CodingHook {
  requestId: string;
  toolName: string;
  commandPreview: string;
  workspaceId?: string;
  createdAt?: string;
}

export interface QuantStrategy {
  id: string;
  name: string;
  status: string;
  pbo?: number;
}

export interface QuantPosition {
  symbol: string;
  qty: number;
  side: string;
  unrealizedPnl?: number;
}

export interface OutboxItem {
  id: string;
  title: string;
  recipient: string;
  payloadSummary: string;
  status: string;
}

export interface MemoryProposal {
  proposalId: string;
  subject: string;
  predicate: string;
  object: string;
  confidence?: number;
}

export interface ExperimentRun {
  attemptId: string;
  backend: string;
  state: string;
}

export class WorkbenchCapabilityPolicy {
  static isPackDisabledError(message: string): boolean {
    return message.toLowerCase().includes('pack_disabled');
  }

  static normalizeWorkbench(id: string): WorkbenchId {
    const lower = id.trim().toLowerCase();
    if (lower === 'quant' || lower === 'research' || lower === 'assistant') {
      return lower;
    }
    return 'coding';
  }
}

