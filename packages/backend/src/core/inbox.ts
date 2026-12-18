import { randomUUID } from 'node:crypto'
import type { Approval, ResolvedApproval, Notice, PermissionRequest, Params } from '@endash/protocol'
import { sanitized, type EventBus } from '../events.js'
import { notice, Rejected } from '../ai/errors.js'

const kinds: Record<Approval['action'], ResolvedApproval['kind']> = {
  read: 'readSensitive',
  write: 'writeFile',
  execute: 'runCommand',
  network: 'network',
}

export class Inbox {
  private readonly requests = new Map<string, { approval: Approval; settle(value: boolean): void }>()

  private readonly records: ResolvedApproval[] = []

  constructor(private readonly events: EventBus) {
    const folders = new Map<string, string>()
    const interrupted = new Set<string>()
    const open = new Map<string, Omit<ResolvedApproval, 'decision' | 'resolvedAt' | 'sequence'>>()
    events.subscribe(0, (event) => {
      if (event.type === 'server.started') for (const id of open.keys()) interrupted.add(id)
      if (event.type === 'agent.created' || event.type === 'agent.updated')
        folders.set(event.payload.id, event.payload.folder)
      if (event.type === 'agent.deleted') folders.delete(event.payload.agentId)
      if (event.type === 'approval.requested') {
        const { id, agentId, action, target, notice, cwd, network } = event.payload
        const merge = notice.key === 'workspace.merge'
        open.set(id, {
          id,
          agentId,
          kind: merge ? 'mergeWork' : kinds[action],
          subject: target,
          reason: notice,
          folder: cwd ?? (merge ? target : (folders.get(agentId) ?? null)),
          network,
          requestedAt: event.timestamp,
        })
      }
      if (event.type === 'approval.resolved') {
        const { id, decision, allowed } = event.payload
        const request = open.get(id)
        if (!request) return
        open.delete(id)
        const legacy = allowed ? 'approved' : interrupted.has(id) ? 'expired' : 'denied'
        interrupted.delete(id)
        this.records.push({
          ...request,
          decision: decision ?? legacy,
          actor: event.payload.actor,
          resolvedAt: event.timestamp,
          sequence: event.sequence,
        })
      }
    })
    for (const { id, agentId } of [...open.values()]) this.publish(id, agentId, 'expired')
  }

  history({ agentId, beforeSequence, limit = 200 }: Params<'approvals.history'> = {}) {
    const page: ResolvedApproval[] = []
    for (let i = this.records.length - 1; i >= 0 && page.length < limit; i--) {
      const item = this.records[i]!
      if ((agentId && item.agentId !== agentId) || (beforeSequence !== undefined && item.sequence >= beforeSequence))
        continue
      page.push(item)
    }
    return page
  }

  private publish(id: string, agentId: string, decision: ResolvedApproval['decision']) {
    this.events.publish({
      type: 'approval.resolved',
      agentId,
      payload: { id, decision, actor: decision === 'expired' ? 'system' : 'user', allowed: decision === 'approved' },
    })
  }

  pending() {
    return [...this.requests.values()].map((item) => item.approval)
  }

  ask(request: PermissionRequest, signal: AbortSignal, label?: Notice): Promise<boolean> {
    signal.throwIfAborted()
    const id = randomUUID()
    const key = request.action === 'network' && request.network ? 'approval.shellNetwork' : 'approval.' + request.action
    const params = { target: request.target, ...(request.cwd ? { cwd: request.cwd } : {}) }
    const approval = sanitized({
      type: 'approval.requested' as const,
      payload: { ...request, id, notice: label ?? notice(key, params) },
    }).payload
    return new Promise((resolve) => {
      const abort = () => this.finish(id, 'expired')
      this.requests.set(id, {
        approval,
        settle: (value) => {
          signal.removeEventListener('abort', abort)
          resolve(value)
        },
      })
      signal.addEventListener('abort', abort, { once: true })
      this.events.publish({ type: 'approval.requested', agentId: request.agentId, payload: approval })
    })
  }

  resolve(id: string, allowed: boolean) {
    this.finish(id, allowed ? 'approved' : 'denied')
  }

  private finish(id: string, decision: ResolvedApproval['decision']) {
    const entry = this.requests.get(id)
    if (!entry) throw new Rejected('approval.expired')
    this.publish(id, entry.approval.agentId, decision)
    this.requests.delete(id)
    entry.settle(decision === 'approved')
  }
}
