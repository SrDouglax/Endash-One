import type { ChangeHistory } from './history.js'
import type { CredentialVault } from './vault.js'

export interface PermissionRequest {
  agentId: string
  action: 'read' | 'write' | 'execute' | 'network'
  target: string
}

export interface Permissions {
  check(request: PermissionRequest): 'allow' | 'ask' | 'deny'
}

export interface ApprovalInbox {
  pending(): readonly (PermissionRequest & { id: string })[]
}

export interface GlobalCreditLimit {
  current(): { credits: number; window: 'day' | 'month' | 'session' } | undefined
}

export interface ProtectedCore {
  readonly permissions: Permissions
  readonly approvals: ApprovalInbox
  readonly credentials: CredentialVault
  readonly limit: GlobalCreditLimit
  readonly history: ChangeHistory
}

export class BaseCore implements ProtectedCore {
  readonly permissions: Permissions = { check: () => 'deny' }
  readonly approvals: ApprovalInbox = { pending: () => [] }
  readonly limit: GlobalCreditLimit = { current: () => undefined }

  constructor(readonly credentials: CredentialVault, readonly history: ChangeHistory) {}
}
