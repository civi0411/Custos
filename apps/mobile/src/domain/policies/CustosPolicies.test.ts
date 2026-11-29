import { describe, expect, it } from 'vitest'
import {
  AuthorityEpochPolicy,
  RetryIdempotencyPolicy,
  TriagePriorityPolicy,
  WorkbenchCapabilityPolicy,
} from './CustosPolicies'
import type { TriageItem } from '../models/CustosModels'

describe('Custos Domain Policies', () => {
  it('pins approvals above asks and caps needs_you at 5', () => {
    const items: TriageItem[] = [
      { id: '1', personaId: 'coding', bucket: 'needs_you', kind: 'ask_question', title: 'Q1', summary: '', createdAt: '' },
      { id: '2', personaId: 'coding', bucket: 'needs_you', kind: 'ask_question', title: 'Q2', summary: '', createdAt: '' },
      { id: '3', personaId: 'coding', bucket: 'needs_you', kind: 'permit_approval', title: 'P1', summary: '', createdAt: '' },
      { id: '4', personaId: 'coding', bucket: 'needs_you', kind: 'hook_permission', title: 'H1', summary: '', createdAt: '' },
      { id: '5', personaId: 'coding', bucket: 'needs_you', kind: 'ask_question', title: 'Q3', summary: '', createdAt: '' },
      { id: '6', personaId: 'coding', bucket: 'needs_you', kind: 'ask_question', title: 'Q4', summary: '', createdAt: '' },
    ]
    const res = TriagePriorityPolicy.selectVisibleNeedsYou(items, false)
    expect(res.total).toBe(6)
    expect(res.visible.length).toBe(5)
    expect(res.hiddenCount).toBe(1)
    expect(res.visible[0].id).toBe('3')
    expect(res.visible[1].id).toBe('4')
  })

  it('enforces monotonic authority epoch revocation and command_id idempotency', () => {
    expect(AuthorityEpochPolicy.isRevoked(1, 1)).toBe(false)
    expect(AuthorityEpochPolicy.isRevoked(1, 2)).toBe(true)

    expect(RetryIdempotencyPolicy.isReadMethod('v1.personas.list')).toBe(true)
    expect(RetryIdempotencyPolicy.isReadMethod('v1.tasks.create')).toBe(false)
    const mut = RetryIdempotencyPolicy.ensureCommandId('v1.tasks.create', { title: 'x' })
    expect(typeof mut.command_id).toBe('string')
  })

  it('canonicalizes workbench aliases and detects pack_disabled', () => {
    expect(WorkbenchCapabilityPolicy.canonicalize('copilot')).toBe('assistant')
    expect(WorkbenchCapabilityPolicy.canonicalize('engineering')).toBe('coding')
    expect(WorkbenchCapabilityPolicy.isPackDisabledError('pack_disabled: quant')).toBe(true)
  })
})

