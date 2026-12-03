/**
 * Adapts `custos-daemon` `v1.*` JSON results into the shapes expected by
 * `apps/mobile` UI Zod schemas, and provides safe local defaults for
 * client-local UI state. Unsupported host and connector domains pass through to the daemon so they
 * fail visibly instead of appearing as empty or successful data.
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
  return { handled: false }
}

export function adaptCustosResult(originalMethod: string, result: unknown): unknown {
  if (originalMethod === 'status.get') {
    const raw = (typeof result === 'object' && result !== null ? result : {}) as Record<string, unknown>
    return raw
  }

  if (originalMethod === 'host.platform') {
    const raw = (typeof result === 'object' && result !== null ? result : {}) as Record<string, unknown>
    return typeof raw.hostPlatform === 'string' ? { platform: raw.hostPlatform } : {}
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

  if (originalMethod === 'stats.summary') {
    const raw = (typeof result === 'object' && result !== null ? result : {}) as Record<string, unknown>
    return {
      ...(typeof raw.agents_spawned === 'number' && { totalAgentsSpawned: raw.agents_spawned }),
      ...(typeof raw.pull_requests_count === 'number' && { totalPRsCreated: raw.pull_requests_count }),
      ...(typeof raw.total_agent_time_ms === 'number' && { totalAgentTimeMs: raw.total_agent_time_ms }),
    }
  }

  if (originalMethod === 'preflight.detectAgents' || originalMethod === 'preflight.detectRemoteAgents') {
    const arr = Array.isArray(result) ? result : []
    return { agents: arr, capabilities: arr }
  }

  return result
}

