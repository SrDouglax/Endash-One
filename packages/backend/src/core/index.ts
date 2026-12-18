import type { ChangeHistory } from './history.js'
import type { CredentialVault } from './vault.js'
import type { Inbox } from './inbox.js'
import type { PermissionEngine } from './permissions.js'
import type { UsagePolicy } from './limit.js'

export interface ProtectedCore {
  readonly permissions: PermissionEngine
  readonly approvals: Inbox
  readonly credentials: CredentialVault
  readonly limit: UsagePolicy
  readonly history: ChangeHistory
}

export class BaseCore implements ProtectedCore {
  constructor(
    readonly credentials: CredentialVault,
    readonly history: ChangeHistory,
    readonly permissions: PermissionEngine,
    readonly approvals: Inbox,
    readonly limit: UsagePolicy,
  ) {}
}
