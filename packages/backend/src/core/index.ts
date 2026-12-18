import type { ChangeHistory } from './history.js'
import type { CredentialVault } from './vault.js'
import type { PermissionEngine, Inbox } from './permissions.js'
import type { CreditPolicy } from './limit.js'

export interface ProtectedCore {
  readonly permissions: PermissionEngine
  readonly approvals: Inbox
  readonly credentials: CredentialVault
  readonly limit: CreditPolicy
  readonly history: ChangeHistory
}

export class BaseCore implements ProtectedCore {
  constructor(
    readonly credentials: CredentialVault,
    readonly history: ChangeHistory,
    readonly permissions: PermissionEngine,
    readonly approvals: Inbox,
    readonly limit: CreditPolicy,
  ) {}
}
