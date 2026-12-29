export interface DaemonTransport {
  request<T>(method: string, params?: Record<string, any>): Promise<T>;
}

export function awaitAbortable<T>(operation: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return operation;
  if (signal.aborted) return Promise.reject(signal.reason ?? new DOMException('Request aborted', 'AbortError'));
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason ?? new DOMException('Request aborted', 'AbortError'));
    signal.addEventListener('abort', onAbort, { once: true });
    operation.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}

/**
 * Declarative Local API method classification aligned 1-for-1 with Rust `MethodSpec`
 * (`sdk/protocol/src/local_api/method_specs.rs` and `apps/daemon/src/api/commands.rs`).
 */
export const READ_EXACT_METHODS: readonly string[] = [
  'v1.ping',
  'v1.health',
  'v1.governance.snapshot',
  'v1.blackboard.artifacts.list',
  'v1.artifacts.list_scoped',
  'v1.research.index.search_hybrid',
  'v1.local_models.hub.files',
  'v1.system.storage.quota.get',
  'packages.list_inventory',
  'v1.packages.list_inventory',
  'custos.packages.list_inventory',
  'v1.datasets.list',
  'datasets.list',
  'v1.datasets.inspect',
  'datasets.inspect',
  'v1.quant.universe.get_as_of',
  'v1.quant.fundamentals.list_pit',
  'v1.quant.ledger.count_fenced',
  'v1.quant.worker.columnar_scan',
  'v1.research.index.search_vectors',
  'v1.terminal.write',
  'v1.terminal.resize',
  'v1.gateway.hardware_fit',
  'v1.system.decide',
  'v1.datasets.validate_recipe',
  'v1.workspaces.symbol_index.rank',
];

export const READ_SUFFIXES: readonly string[] = [
  '.get',
  '.list',
  '.read',
  '.tree',
  '.diff',
  '.file',
  '.repository',
  '.account',
  '.github',
  '.accounts',
  '.observe',
  '.evaluate',
  '.status',
  '.stats',
  '.history',
  '.inspect_dirty',
  '.detect',
  '.pick_folder',
  '.compare',
  '.pricing',
  '.probe',
  '.catalog',
  '.snapshot',
  '.screenshot',
  '.metrics',
  '.usage',
  '.journal',
  '.overview',
  '.runs',
  '.inspect',
  '.logs',
  '.findings',
  '.errors',
  '.profiles',
  '.session_runs',
  '.hardware',
  '.instances',
  '.preflight',
  '.viewer',
  '.auth_status',
  '.lineage_graph',
  '.capabilities',
  '.compute',
  '.assess',
  '.pending',
  '.summary',
  '.live_run',
  '.waterfall',
  '.spans',
  '.explain',
  '.pending_payload',
  '.telemetry',
  '.discover',
  '.search',
  '.lookup',
];

/**
 * Endpoint semantics: Conservative suffixes for methods that are strictly idempotent
 * and safe to retry automatically on network blip without side effects or UI prompts.
 * Excludes `.probe`, `.detect`, `.compare`, `.pick_folder`, `.lookup`, and mutation commands.
 */
export const RETRY_SAFE_SUFFIXES: readonly string[] = [
  '.get',
  '.list',
  '.read',
  '.tree',
  '.diff',
  '.status',
  '.stats',
  '.history',
  '.inspect_dirty',
  '.pricing',
  '.catalog',
  '.snapshot',
  '.screenshot',
  '.pending_payload',
  '.search',
  '.telemetry',
  '.metrics',
];

export const isReadMethod = (method: string): boolean => {
  const m = method.toLowerCase();
  if (m === 'v1.quant.sweep.evaluate' || m === 'v1.workspace.git.account') return false;
  return READ_EXACT_METHODS.includes(m) || READ_SUFFIXES.some((suffix) => m.endsWith(suffix));
};

export const isRetrySafeMethod = (method: string): boolean => {
  const m = method.toLowerCase();
  return (
    m === 'v1.ping' ||
    m === 'v1.health' ||
    RETRY_SAFE_SUFFIXES.some((suffix) => m.endsWith(suffix))
  );
};

export const isTransportError = (err: unknown): boolean => {
  const errMsg = String((err as any)?.message || err || '');
  return (
    errMsg.includes('failed to connect') ||
    errMsg.includes('channel closed') ||
    errMsg.includes('Broken pipe') ||
    errMsg.includes('NetworkError') ||
    errMsg.includes('IPC') ||
    errMsg.includes('Failed to fetch') ||
    errMsg.includes('Load failed')
  );
};

export const generateCommandId = (): string => {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? `cmd_${crypto.randomUUID()}`
    : `cmd_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
};

export function prepareRequestParams(method: string, params: Record<string, any> = {}): Record<string, any> {
  const finalParams = { ...params };
  if (!isReadMethod(method) && !finalParams.command_id) {
    finalParams.command_id = generateCommandId();
  }
  return finalParams;
}

export interface RequestRetryDecision {
  shouldRetry: boolean;
  preserveCommandId: boolean;
  reason: string;
}

export function evaluateRetry(method: string, params: Record<string, any>, error: unknown): RequestRetryDecision {
  if (method.toLowerCase() === 'v1.terminal.write') {
    return { shouldRetry: false, preserveCommandId: false, reason: 'terminal_input' };
  }
  const errMsg = String((error as any)?.message || error || '');
  // Business rejections (Validation, NotFound, Conflict, Forbidden) must NEVER retry
  if (!isTransportError(error) && errMsg.length > 0 && !errMsg.includes('timeout')) {
    return { shouldRetry: false, preserveCommandId: false, reason: 'business_rejection' };
  }
  // Pure idempotent read methods can always be retried
  if (isRetrySafeMethod(method)) {
    return { shouldRetry: true, preserveCommandId: false, reason: 'idempotent_read' };
  }
  // If it's a mutation with a stable command_id, retry is permissible while preserving the exact command_id
  if (!isReadMethod(method) && typeof params.command_id === 'string' && params.command_id.trim()) {
    return { shouldRetry: true, preserveCommandId: true, reason: 'idempotent_command_id' };
  }
  // Conservative no-retry for unknown or effectful methods
  return { shouldRetry: false, preserveCommandId: false, reason: 'effectful_no_retry' };
}
