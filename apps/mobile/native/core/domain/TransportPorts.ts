import type { ConnectionState } from './MobileModels';

export interface DaemonEvent {
  type: string;
  payload: Record<string, unknown>;
}

export interface DaemonTransportPort {
  configure(endpoint: string, deviceToken: string): void;
  getEndpoint(): string;
  getDeviceToken?(): string;
  getState(): ConnectionState;
  onStateChange(listener: (state: ConnectionState) => void): () => void;
  call<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T>;
  subscribeGlobal(listener: (event: DaemonEvent) => void): () => void;
}

const READ_EXACT = new Set([
  'v1.ping',
  'v1.health',
  'packages.list_inventory',
  'v1.packages.list_inventory',
  'custos.packages.list_inventory',
  'v1.terminal.write',
  'v1.terminal.resize',
]);

const READ_SUFFIXES = [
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
  '.stats',
  '.telemetry',
  '.discover',
  '.search',
];

const MUTATION_SUFFIXES = [
  '.create',
  '.create_dir',
  '.update',
  '.delete',
  '.discard',
  '.prune',
  '.resolve',
  '.batch_resolve',
  '.approve',
  '.dispatch',
  '.reject',
  '.toggle',
  '.run',
  '.ask',
  '.post_message',
  '.stop',
  '.set',
  '.set_enabled',
  '.activate_defaults',
  '.start_run',
  '.cancel_run',
  '.promote',
  '.attach',
  '.open_in_lens',
  '.message',
  '.steer',
  '.stage',
  '.unstage',
  '.commit',
  '.fetch',
  '.pull',
  '.push',
  '.clone',
  '.complete',
  '.advance',
  '.cancel',
  '.write',
  '.spawn',
  '.terminate',
  '.kill_switch',
  '.exchange',
  '.revoke',
];

export class CommandIdPolicy {
  static requiresCommandId(method: string): boolean {
    const m = method.trim().toLowerCase();
    if (!m || READ_EXACT.has(m) || READ_SUFFIXES.some((sfx) => m.endsWith(sfx))) {
      return false;
    }
    return MUTATION_SUFFIXES.some((sfx) => m.endsWith(sfx)) || m.includes('.');
  }

  static ensureCommandId(
    method: string,
    params: Record<string, unknown>,
  ): Record<string, unknown> {
    if (!this.requiresCommandId(method) || typeof params.command_id === 'string') {
      return params;
    }
    const id = `mob_cmd_${Date.now()}_${Math.random().toString(16).slice(2, 10)}`;
    return { ...params, command_id: id };
  }
}

export function isPackDisabledError(raw: string): boolean {
  const lower = raw.toLowerCase();
  return (
    lower.includes('not installed') ||
    lower.includes('disabled') ||
    lower.includes('unknown method') ||
    lower.includes('pack is not enabled')
  );
}
