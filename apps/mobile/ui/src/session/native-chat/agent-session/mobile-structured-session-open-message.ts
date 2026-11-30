import { formatAgentTypeLabel } from '@custos-shared/agent-status/presentation/agent-type-label'
import type { StructuredSessionOpenFailure } from '@custos-shared/agent-session/view/open-structured-agent-session'
import { translate } from '../../../i18n/mobile-i18n'

export function mobileStructuredSessionOpenMessage(
  reason: StructuredSessionOpenFailure['reason'],
  displayLabel?: string,
  surface?: StructuredSessionOpenFailure['surface'],
  workspaceKind?: StructuredSessionOpenFailure['workspaceKind']
): string {
  if (reason === 'gone' && surface === 'terminal') {
    return translate(
      'session.structuredOpen.paneUnavailable',
      "Agent's pane is no longer available."
    )
  }
  if (reason === 'workspace-missing') {
    if (workspaceKind === 'project') {
      return translate(
        'session.structuredOpen.projectRemoved',
        'The project was removed from Custos.'
      )
    }
    return workspaceKind === 'folder'
      ? translate(
          'session.structuredOpen.folderWorkspaceRemoved',
          'The folder workspace was removed.'
        )
      : translate('session.structuredOpen.worktreeDeleted', 'The worktree was deleted.')
  }
  if (!displayLabel || displayLabel === 'unknown') {
    switch (reason) {
      case 'gone':
        return translate(
          'session.structuredOpen.goneGeneric',
          "Agent's chat is no longer on this host, so it cannot be reopened here."
        )
      case 'unknown':
        return translate(
          'session.structuredOpen.unknownGeneric',
          "Agent's chat could not be found on this host. Reconnect to its computer and try again."
        )
      case 'unsupported':
        return translate(
          'session.structuredOpen.unsupportedGeneric',
          "Agent's chat can't be reopened until Custos is updated."
        )
      case 'unreachable':
        return translate(
          'session.structuredOpen.unreachableGeneric',
          "Agent's chat is not available yet. Retry in a moment."
        )
    }
  }
  const agent = formatAgentTypeLabel(displayLabel)
  switch (reason) {
    case 'gone':
      return translate(
        'session.structuredOpen.gone',
        "{{agent}}'s chat is no longer on this host, so it cannot be reopened here.",
        { agent }
      )
    case 'unknown':
      return translate(
        'session.structuredOpen.unknown',
        "{{agent}}'s chat could not be found on this host. Reconnect to its computer and try again.",
        { agent }
      )
    case 'unsupported':
      return translate(
        'session.structuredOpen.unsupported',
        "{{agent}}'s chat can't be reopened until Custos is updated.",
        { agent }
      )
    case 'unreachable':
      return translate(
        'session.structuredOpen.unreachable',
        "{{agent}}'s chat is not available yet. Retry in a moment.",
        { agent }
      )
  }
}
