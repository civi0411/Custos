/**
 * Layer 1 (Domain — Zero I/O): Canonical Custos Mobile Entities & Value Objects.
 * Aligned 1-to-1 with `custos-contracts` and `desktop_ui_architecture_standards.md`.
 */

export type WorkbenchId = 'assistant' | 'coding' | 'research' | 'quant'

export interface HostNode {
  readonly id: string
  readonly name: string
  readonly endpoint: string
  readonly relayUrl?: string
  readonly authorityEpoch: number
  readonly connectionState: 'connected' | 'reconnecting_silent' | 'degraded' | 'disconnected'
}

export interface PersonaProfile {
  readonly id: string
  readonly name: string
  readonly role: string
  readonly defaultWorkbench: WorkbenchId
  readonly enabled: boolean
}

export type TriageBucket = 'needs_you' | 'up_next' | 'handled'

export interface TriageItem {
  readonly id: string
  readonly personaId: string
  readonly bucket: TriageBucket
  readonly kind: 'permit_approval' | 'hook_permission' | 'ask_question' | 'look_around' | 'task_result'
  readonly title: string
  readonly summary: string
  readonly createdAt: string
}

export interface PersonaRoom {
  readonly id: string
  readonly title: string
  readonly memberPersonaIds: readonly string[]
  readonly defaultWorkbench: WorkbenchId
}

/** 3-Tier Workspace Hierarchy: Project Group -> Workspace/Repo -> Worktree */
export interface WorktreeNode {
  readonly id: string
  readonly parentWorkspaceId: string
  readonly branch: string
  readonly path: string
  readonly isMain: boolean
  readonly dirtyCount: number
}

export interface WorkspaceNode {
  readonly id: string
  readonly projectGroup: string
  readonly name: string
  readonly rootPath: string
  readonly worktrees: readonly WorktreeNode[]
}

