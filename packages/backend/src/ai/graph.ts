import { retiredProvider, unconfigured } from '../providers/retired.js'
import { nextRevision } from '../revision.js'
import { randomUUID } from 'node:crypto'
import { realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { relative, resolve } from 'node:path'
import type { Agent, AgentMessage, AgentStatus, Params } from '@endash/protocol'
import type { EventBus } from '../events.js'
import { modes, ProviderGuarantees } from '../providers/guarantees.js'
import { notice, Rejected } from './errors.js'

export { modes }
export function within(folder: string, target: string) {
  const path = relative(folder, target)
  return path !== '..' && !path.startsWith('../')
}

export class Graph {
  readonly agents = new Map<string, Agent>()
  private readonly links = new Map<string, Params<'agents.connect'>>()
  private readonly offsets = new Map<string, number>()
  private readonly messages = new Map<string, AgentMessage[]>()

  constructor(private readonly events: EventBus) {
    events.subscribe(0, (event) => {
      switch (event.type) {
        case 'agent.created':
        case 'agent.updated':
          this.agents.set(event.payload.id, { revision: 0, ...event.payload })
          break
        case 'agent.deleted':
          this.agents.delete(event.payload.agentId)
          this.offsets.delete(event.payload.agentId)
          this.messages.delete(event.payload.agentId)
          for (const [key, edge] of this.links) {
            if ([edge.from, edge.to].includes(event.payload.agentId)) this.links.delete(key)
          }
          break
        case 'agent.connected':
          this.links.set(this.key(event.payload), event.payload)
          break
        case 'agent.disconnected':
          this.links.delete(this.key(event.payload))
          break
        case 'agent.status':
          this.get(event.payload.agentId).status = event.payload.status
          break
        case 'context.compacted': {
          const { agentId, through } = event.payload
          const count = through - this.offset(agentId)
          if (count > 0) {
            this.messages.get(agentId)?.splice(0, count)
            this.offsets.set(agentId, through)
          }
          break
        }
        case 'agent.message': {
          const list = this.messages.get(event.payload.agentId) ?? []
          list.push(event.payload)
          this.messages.set(event.payload.agentId, list)
        }
      }
    })
    if (!this.agents.has('main'))
      this.events.publish({
        type: 'agent.created',
        agentId: 'main',
        payload: {
          id: 'main',
          revision: 0,
          parent: null,
          kind: 'main',
          mode: 'read',
          folder: realpathSync(homedir()),
          status: 'idle',
          depth: 4,
          provider: 'endash.providers.openai',
          model: 'gpt-4.1-mini',
        },
      })
    for (const agent of this.agents.values()) {
      if (!['idle', 'done', 'error'].includes(agent.status)) this.status(agent.id, 'idle')
    }
  }

  list() {
    return { agents: [...this.agents.values()], links: [...this.links.values()] }
  }

  offset(id: string) {
    return this.offsets.get(id) ?? 0
  }

  context(id: string) {
    return this.messages.get(id) ?? []
  }

  child(parentId: string, ref: string) {
    const children = [...this.agents.values()].filter((agent) => agent.parent === parentId)
    if (children.some((agent) => agent.id === ref)) return ref
    const wanted = ref.trim().toLowerCase()
    const named = children.filter((agent) => agent.profile?.name?.trim().toLowerCase() === wanted)
    return named.length === 1 ? named[0]!.id : ref
  }

  get(id: string) {
    const agent = this.agents.get(id)
    if (!agent) throw new Rejected('agent.unknown')
    return agent
  }

  status(agentId: string, status: AgentStatus) {
    if (this.get(agentId).status !== status) {
      this.events.publish({ type: 'agent.status', agentId, payload: { agentId, status } })
    }
  }

  private key({ from, to }: Params<'agents.connect'>) {
    return JSON.stringify([from, to].sort())
  }

  connected(from: string, to: string) {
    return this.links.has(this.key({ from, to }))
  }

  link(edge: Params<'agents.connect'>, connect: boolean) {
    this.get(edge.from)
    this.get(edge.to)
    if (edge.from === edge.to) throw new Rejected('agent.selfConnection')
    this.events.publish({ type: connect ? 'agent.connected' : 'agent.disconnected', agentId: edge.from, payload: edge })
  }

  private folder(root: string, folder?: string) {
    try {
      return realpathSync(resolve(root, folder ?? '.'))
    } catch {
      throw new Rejected('agent.invalidFolder')
    }
  }

  providerAllowed(agent: Agent) {
    if (
      agent.needsModel ||
      agent.provider === retiredProvider ||
      agent.provider === unconfigured ||
      agent.model === unconfigured
    )
      throw new Rejected('providers.modelRequired')
    if (agent.parent && !ProviderGuarantees.permits(agent, this.get(agent.parent)))
      throw new Rejected('permissions.parentCap')
  }

  private validate(agent: Agent, parent?: Agent, checkProvider = true) {
    if (!statSync(agent.folder, { throwIfNoEntry: false })?.isDirectory()) throw new Rejected('agent.invalidFolder')
    if (checkProvider && !agent.needsModel) this.providerAllowed(agent)
    if (!parent) return
    if (agent.depth >= parent.depth || agent.depth < 0) throw new Rejected('agent.depthExceeded')
    if (modes.indexOf(agent.mode) > modes.indexOf(parent.mode)) throw new Rejected('permissions.parentCap')
    if (!within(parent.folder, agent.folder)) throw new Rejected('agent.folderOutsideParent')
  }

  create(input: Params<'agents.create'>, delegated = false) {
    const parent = this.get(input.parent)
    const agent: Agent = {
      id: randomUUID(),
      revision: 0,
      profile: input.profile,
      parent: parent.id,
      kind: delegated ? 'delegated' : 'canvas',
      mode: input.mode ?? parent.mode,
      depth: input.depth ?? parent.depth - 1,
      folder: this.folder(parent.folder, input.folder),
      status: 'idle',
      model: input.model ?? parent.model,
      provider: input.provider ?? parent.provider,
    }
    this.validate(agent, parent)
    this.events.publish({ type: 'agent.created', agentId: agent.id, payload: agent })
    return agent
  }

  update({ agentId, revision, ...patch }: Params<'agents.update'>) {
    const current = this.get(agentId)
    const next = {
      ...current,
      ...patch,
      revision: nextRevision(current.revision, revision),
      folder: this.folder(current.folder, patch.folder),
    }
    if (current.needsModel && (patch.provider || patch.model)) {
      if (!patch.provider || !patch.model || patch.model === unconfigured) throw new Rejected('providers.modelRequired')
      delete next.needsModel
    }
    this.validate(next, next.parent ? this.get(next.parent) : undefined)
    const changes: Agent[] = [next]
    for (const parent of changes) {
      for (const child of this.agents.values()) {
        if (child.parent !== parent.id) continue
        const limited = {
          ...child,
          revision: (child.revision ?? 0) + 1,
          depth: Math.min(child.depth, parent.depth - 1),
          folder: within(child.folder, parent.folder) ? parent.folder : child.folder,
          mode: modes.indexOf(child.mode) > modes.indexOf(parent.mode) ? parent.mode : child.mode,
        }
        this.validate(limited, parent, false)
        if (limited.depth !== child.depth || limited.mode !== child.mode || limited.folder !== child.folder)
          changes.push(limited)
      }
    }
    this.events.publishMany(
      changes.reverse().map((payload) => ({ type: 'agent.updated', agentId: payload.id, payload })),
    )
    if (next.mode === 'full' && current.mode !== next.mode) {
      this.events.publish({
        type: 'agent.notice',
        agentId,
        payload: { agentId, notice: notice('permissions.fullWarning') },
      })
    }
    return next
  }

  deleteBranch({ agentId, revision }: Params<'agents.deleteBranch'>, check: (id: string) => void) {
    const root = this.get(agentId)
    if (!root.parent) throw new Rejected('agent.hasDependents')
    if (revision !== undefined) nextRevision(root.revision, revision)
    const children = new Map<string, string[]>()
    for (const agent of this.agents.values()) {
      if (!agent.parent) continue
      const list = children.get(agent.parent) ?? []
      list.push(agent.id)
      children.set(agent.parent, list)
    }
    const agentIds = [agentId]
    for (const id of agentIds) {
      check(id)
      for (const child of children.get(id) ?? []) agentIds.push(child)
    }
    agentIds.reverse()
    this.events.publishMany(agentIds.map((agentId) => ({ type: 'agent.deleted', agentId, payload: { agentId } })))
    return { agentIds }
  }

  delete(agentId: string) {
    if (!this.get(agentId).parent || [...this.agents.values()].some((a) => a.parent === agentId)) {
      throw new Rejected('agent.hasDependents')
    }
    this.events.publish({ type: 'agent.deleted', agentId, payload: { agentId } })
  }
}
