import type { RpcResponse } from '../rpc/rpc-wire-types'
import { adaptCustosResult, tryHandleLocalUiOrDisabledRpc } from './custos-response-adapter'

export type CustosRpcCall = {
  method: string
  params: Record<string, unknown>
}

const DIRECT_METHOD_MAP: Record<string, string> = {
  'status.get': 'v1.health',
  'preflight.check': 'v1.health',
  'preflight.detectAgents': 'v1.capabilities.list',
  'preflight.detectRemoteAgents': 'v1.capabilities.list',
  'preflight.refreshAgents': 'v1.capabilities.list',
  'skills.discover': 'v1.capabilities.list',
  'bots.list': 'v1.personas.list',
  'bots.roster': 'v1.personas.list',
  'bots.agentChoices': 'v1.personas.list',
  'bots.items.owner.list': 'v1.personas.items.list',
  'bots.items.resolve': 'v1.personas.items.resolve',
  'bots.ask': 'v1.personas.ask',
  'bots.groups.list': 'v1.personas.rooms.list',
  'bots.groups.create': 'v1.personas.rooms.create',
  'bots.groups.read': 'v1.personas.rooms.history',
  'bots.groups.messages': 'v1.personas.rooms.history',
  'bots.groups.send': 'v1.personas.rooms.post_message',
  'worktree.ps': 'v1.tasks.list',
  'worktree.list': 'v1.workspaces.list',
  'worktree.show': 'v1.tasks.get',
  'worktree.create': 'v1.workspaces.create',
  'repo.list': 'v1.workspaces.list',
  'project.list': 'v1.workspaces.list',
  'projectGroup.list': 'v1.workspaces.list',
  'folderWorkspace.list': 'v1.workspaces.list',
  'projectHostSetup.list': 'v1.workspaces.list',
  'session.tabs.list': 'v1.terminal.list',
  'session.tabs.createTerminal': 'v1.terminal.spawn',
  'session.tabs.close': 'v1.terminal.terminate',
  'terminal.list': 'v1.terminal.list',
  'terminal.send': 'v1.terminal.write',
  'terminal.close': 'v1.terminal.terminate',
  'terminal.clearBuffer': 'v1.terminal.read',
  'agentSession.create': 'v1.workflow.start_run',
  'agentSession.cancel': 'v1.workflow.cancel_run',
  'agent.launch': 'v1.workflow.start_run',
  'automation.list': 'v1.automation.jobs.list',
  'automation.runs': 'v1.automation.jobs.list',
  'automation.runNow': 'v1.automation.jobs.run',
  'automation.create': 'v1.automation.jobs.create',
  'automation.update': 'v1.automation.jobs.toggle',
  'stats.summary': 'v1.stats.summary',
  'files.read': 'v1.workspace.files.read',
  'files.list': 'v1.workspace.files.tree',
  'files.browseServerDir': 'v1.workspace.files.tree',
  'files.createFile': 'v1.workspace.files.write',
  'git.status': 'v1.workspace.git.repository',
  'git.diff': 'v1.workspace.diff',
  'git.branchDiff': 'v1.workspace.diff',
  'git.commit': 'v1.workspace.git.commit',
  'git.bulkStage': 'v1.workspace.git.stage',
  'settings.get': 'v1.settings.get',
  'settings.update': 'v1.settings.set',
  'orchestration.approvalAnswer': 'v1.hooks.permission.resolve',
  'orchestration.workerDockRead': 'v1.hooks.permission.pending',
  'pairing.exchangeTicket': 'v1.pairing.exchange',
  'pairing.getEndpoints': 'v1.pairing.devices.list',
  'mobileWeb.bundle-manifest': 'v1.mobile.bundle.manifest',
  'mobileWeb.bundle-chunk': 'v1.mobile.bundle.chunk',
}

/** Translates legacy Orca RPC method names to Custos `v1.*` JSON-RPC calls. */
export function translateToCustosRpc(method: string, params?: unknown): CustosRpcCall {
  const safeParams =
    params !== null && typeof params === 'object' && !Array.isArray(params)
      ? (params as Record<string, unknown>)
      : {}
  if (method.startsWith('v1.')) {
    return { method, params: safeParams }
  }
  const mapped = DIRECT_METHOD_MAP[method]
  if (mapped) {
    return { method: mapped, params: safeParams }
  }
  if (method.startsWith('mcp.')) {
    return { method: `v1.mcp.${method.slice(4)}`, params: safeParams }
  }
  if (method.startsWith('github.')) {
    return { method: `v1.github.${method.slice(7)}`, params: safeParams }
  }
  if (method.startsWith('bots.')) {
    return { method: 'v1.personas.list', params: safeParams }
  }
  return { method, params: safeParams }
}

export { tryHandleLocalUiOrDisabledRpc }

/** Converts Custos `ApiResponse` `{ id, result, error }` into mobile `RpcResponse`. */
export function toMobileRpcResponse(
  id: string,
  raw: unknown,
  originalMethod = ''
): RpcResponse {
  if (typeof raw !== 'object' || raw === null) {
    return {
      id,
      ok: false,
      error: { code: 'invalid_response', message: 'Custos daemon returned non-object JSON' },
    }
  }
  const obj = raw as Record<string, unknown>
  if (typeof obj.error === 'string' && obj.error.length > 0) {
    const code = obj.error.startsWith('Forbidden:') ? 'unauthorized' : 'rpc_error'
    return { id, ok: false, error: { code, message: obj.error } }
  }
  if (obj.error !== null && typeof obj.error === 'object') {
    const err = obj.error as Record<string, unknown>
    return {
      id,
      ok: false,
      error: {
        code: typeof err.code === 'string' ? err.code : 'rpc_error',
        message: typeof err.message === 'string' ? err.message : 'Unknown daemon RPC error',
      },
    }
  }
  return { id, ok: true, result: adaptCustosResult(originalMethod, obj.result) }
}
