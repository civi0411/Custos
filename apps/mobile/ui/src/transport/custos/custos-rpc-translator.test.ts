import { describe, expect, it } from 'vitest'
import { adaptCustosResult, tryHandleLocalUiOrDisabledRpc } from './custos-response-adapter'
import { translateToCustosRpc } from './custos-rpc-translator'

describe('Custos RPC compatibility boundary', () => {
  it('does not alias operations with different effects', () => {
    expect(translateToCustosRpc('terminal.clearBuffer').method).toBe('terminal.clearBuffer')
    expect(translateToCustosRpc('automation.update').method).toBe('automation.update')
    expect(translateToCustosRpc('worktree.create').method).toBe('worktree.create')
    expect(translateToCustosRpc('worktree.show').method).toBe('worktree.show')
    expect(translateToCustosRpc('automation.runNow').method).toBe('automation.runNow')
  })

  it('does not collapse legacy inventories into the unrelated workspace list', () => {
    for (const method of [
      'project.list',
      'repo.list',
      'projectGroup.list',
      'folderWorkspace.list',
      'projectHostSetup.list',
      'worktree.list',
      'worktree.ps',
      'automation.list',
      'automation.runs'
    ]) {
      expect(translateToCustosRpc(method).method).toBe(method)
    }
  })

  it('gets host platform from daemon health instead of a client default', () => {
    expect(translateToCustosRpc('host.platform').method).toBe('v1.health')
    expect(adaptCustosResult('host.platform', { hostPlatform: 'win32' })).toEqual({
      platform: 'win32'
    })
    expect(adaptCustosResult('host.platform', {})).toEqual({})
  })

  it('does not turn unsupported connectors or missing stats into successful empty data', () => {
    expect(tryHandleLocalUiOrDisabledRpc('linear.issues.list', {})).toEqual({ handled: false })
    expect(adaptCustosResult('stats.summary', {})).toEqual({})
    expect(adaptCustosResult('status.get', { hostPlatform: 'linux' })).toEqual({
      hostPlatform: 'linux'
    })
  })
})
