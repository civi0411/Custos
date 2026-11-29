import type { TriageItem, WorkbenchId } from '../models/CustosModels'

/** Pure Zero-I/O Domain Policies for Custos Mobile. */

const READ_PREFIXES = ['.get', '.list', '.read', '.history', '.status', '.observe', '.ping', '.health']

export class TriagePriorityPolicy {
  static readonly NEEDS_YOU_CAP = 5

  /** Pins permit & hook approvals above general asks, then caps visible items. */
  static selectVisibleNeedsYou(items: readonly TriageItem[], showAll: boolean): {
    visible: readonly TriageItem[]
    hiddenCount: number
    total: number
  } {
    const needs = items.filter((i) => i.bucket === 'needs_you')
    const approvals = needs.filter(
      (i) => i.kind === 'permit_approval' || i.kind === 'hook_permission'
    )
    const rest = needs.filter(
      (i) => i.kind !== 'permit_approval' && i.kind !== 'hook_permission'
    )
    const ordered = [...approvals, ...rest]
    const visible = showAll ? ordered : ordered.slice(0, this.NEEDS_YOU_CAP)
    return {
      visible,
      hiddenCount: Math.max(0, ordered.length - visible.length),
      total: ordered.length,
    }
  }
}

export class AuthorityEpochPolicy {
  /** Monotonic fail-closed epoch check: any higher host epoch revokes prior session keys. */
  static isRevoked(knownEpoch: number, observedEpoch: number): boolean {
    return observedEpoch > knownEpoch
  }
}

export class RetryIdempotencyPolicy {
  static isReadMethod(method: string): boolean {
    const lower = method.toLowerCase()
    return lower === 'v1.ping' || lower === 'v1.health' || READ_PREFIXES.some((s) => lower.endsWith(s))
  }

  static ensureCommandId(method: string, params: Record<string, unknown>): Record<string, unknown> {
    if (this.isReadMethod(method) || typeof params.command_id === 'string') {
      return params
    }
    const id = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `cmd_${crypto.randomUUID()}`
      : `cmd_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
    return { ...params, command_id: id }
  }
}

export class WorkbenchCapabilityPolicy {
  static canonicalize(raw: string): WorkbenchId {
    switch (raw.toLowerCase()) {
      case 'copilot':
      case 'assistant':
        return 'assistant'
      case 'engineering':
      case 'coding':
        return 'coding'
      case 'research':
        return 'research'
      case 'quant':
        return 'quant'
      default:
        return 'coding'
    }
  }

  static isPackDisabledError(message: string): boolean {
    return message.startsWith('pack_disabled:')
  }
}

