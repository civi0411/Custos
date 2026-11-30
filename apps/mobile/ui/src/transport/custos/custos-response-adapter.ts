/**
 * Adapts `custos-daemon` `v1.*` JSON results into the shapes expected by
 * `apps/mobile` UI Zod schemas, and provides safe local defaults for
 * client-local or disabled third-party Orca domains.
 */

const localUiState = new Map<string, unknown>()

export function tryHandleLocalUiOrDisabledRpc(
  method: string,
  params: Record<string, unknown>
): { handled: true; result: unknown } | { handled: false } {
  if (method === 'ui.get') {
    const key = typeof params.key === 'string' ? params.key : 'default'
    return { handled: true, result: localUiState.get(key) ?? {} }
  }
  if (method === 'ui.set' || method === 'ui.setCollapsed') {
    const key = typeof params.key === 'string' ? params.key : 'default'
    localUiState.set(key, params.value ?? params)
    return { handled: true, result: { ok: true } }
  }
  if (
    method.startsWith('jira.') ||
    method.startsWith('linear.') ||
    method.startsWith('gitlab.') ||
    method.startsWith('aiVault.') ||
    method.startsWith('orcaAccount.') ||
    method.startsWith('connector.') ||
    method.startsWith('webhooks.') ||
    method === 'google.status'
  ) {
    if (method.endsWith('.status') || method === 'google.status') {
      return { handled: true, result: { connected: false, signedIn: false } }
    }
    return { handled: true, result: { items: [], issues: [], teams: [], sessions: [], calls: [] } }
  }
  if (method === 'accounts.list') {
    return { handled: true, result: { accounts: [] } }
  }
  if (method === 'stats.summary') {
    return { handled: true, result: { totalTokens: 0, totalCostUsd: 0, activeRuns: 0 } }
  }
  if (method === 'host.platform') {
    return { handled: true, result: { platform: 'darwin' } }
  }
  return { handled: false }
}

export function adaptCustosResult(originalMethod: string, result: unknown): unknown {
  if (originalMethod === 'status.get') {
    const raw = (typeof result === 'object' && result !== null ? result : {}) as Record<string, unknown>
    return {
      protocolVersion: 1,
      minCompatibleMobileVersion: 1,
      appVersion: '0.1.0',
      hostPlatform: 'darwin',
      machineName: typeof raw.machineName === 'string' ? raw.machineName : 'Custos Host',
      capabilities: [
        'pairing.ticket-exchange.v1',
        'mobile-web-bundle.v1',
        'sovereign-personas.v1',
        'bots.mobile.v1',
        'bots.create.v1',
      ],
      ...raw,
    }
  }

  if (originalMethod === 'bots.list' || originalMethod === 'bots.roster') {
    const obj = (typeof result === 'object' && result !== null ? result : {}) as Record<string, unknown>
    const arr = Array.isArray(result) ? result : Array.isArray(obj.personas) ? obj.personas : []
    return {
      bots: arr.map((p: Record<string, unknown>) => ({
        id: String(p.id ?? ''),
        name: String(p.display_name ?? p.name ?? p.id ?? 'Persona'),
        handle: String(p.handle ?? p.id ?? ''),
        workbench: String(p.default_workbench ?? p.workbench_id ?? 'coding'),
        status: p.enabled === false ? 'disabled' : 'ready',
      })),
    }
  }

  if (originalMethod === 'bots.items.owner.list') {
    const obj = (typeof result === 'object' && result !== null ? result : {}) as Record<string, unknown>
    const arr = Array.isArray(result) ? result : Array.isArray(obj.items) ? obj.items : []
    return { items: arr }
  }

  if (originalMethod === 'bots.groups.list') {
    const obj = (typeof result === 'object' && result !== null ? result : {}) as Record<string, unknown>
    const arr = Array.isArray(result) ? result : Array.isArray(obj.rooms) ? obj.rooms : []
    return { groups: arr }
  }

  if (originalMethod === 'automation.list' || originalMethod === 'automation.runs') {
    const arr = Array.isArray(result) ? result : []
    const items = arr.map((j: Record<string, unknown>) => ({
      id: String(j.id ?? ''),
      name: String(j.name ?? j.id ?? 'Automation'),
      enabled: String(j.status ?? '').toLowerCase() !== 'cancelled',
      status: String(j.status ?? 'pending'),
    }))
    return { automations: items, items, runs: items }
  }

  if (originalMethod === 'stats.summary') {
    const raw = (typeof result === 'object' && result !== null ? result : {}) as Record<string, unknown>
    return {
      totalAgentsSpawned: Number(raw.tasks_count ?? 0),
      totalPRsCreated: Number(raw.pending_hooks ?? 0),
      totalAgentTimeMs: Number(raw.automations_count ?? 0) * 60000,
    }
  }

  if (originalMethod === 'worktree.ps' || originalMethod === 'worktree.list') {
    const obj = (typeof result === 'object' && result !== null ? result : {}) as Record<string, unknown>
    const arr = Array.isArray(result)
      ? result
      : Array.isArray(obj.tasks)
        ? obj.tasks
        : Array.isArray(obj.workspaces)
          ? obj.workspaces
          : []
    const normalized = arr.map((w: Record<string, unknown>) => ({
      worktreeId: String(w.worktreeId ?? w.id ?? ''),
      name: String(w.name ?? w.title ?? w.id ?? 'Workspace'),
      branch: String(w.branch ?? 'main'),
      agents: Array.isArray(w.agents) ? w.agents : [],
      ...w,
    }))
    return { worktrees: normalized, entries: normalized }
  }

  if (originalMethod === 'preflight.detectAgents' || originalMethod === 'preflight.detectRemoteAgents') {
    const arr = Array.isArray(result) ? result : []
    return { agents: arr, capabilities: arr }
  }

  return result
}

