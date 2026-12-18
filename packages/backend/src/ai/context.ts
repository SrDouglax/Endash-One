import type { AgentMessage, Params, Result } from '@endash/protocol'
import type { EventBus } from '../events.js'
import type { Memory } from '../memory/engine.js'
import type { Catalog } from '../providers/setup/catalog.js'
import { scrub } from '../privacy.js'
import type { Graph } from './graph.js'
import { notice, Rejected } from './errors.js'

export class ContextManager {
  private readonly policies = new Map<string,Params<'context.configure'>>()
  private readonly cuts = new Map<string,Result<'context.compact'>>()

  constructor(private readonly graph: Graph, private readonly memory: Memory,
    private readonly events: EventBus, private readonly catalog: Catalog) {
    events.subscribe(0,e => {
      if (e.type === 'context.configured') this.policies.set(e.payload.agentId,e.payload)
      if (e.type === 'context.compacted') this.cuts.set(e.payload.agentId,e.payload)
    })
  }

  configure(input: Params<'context.configure'>) {
    this.graph.get(input.agentId)
    this.events.publish({ type:'context.configured',agentId:input.agentId,payload:input })
  }

  messages(agentId: string): AgentMessage[] {
    const cut = this.cuts.get(agentId)
    const messages = this.graph.context(agentId)
    if (!cut) return messages.slice()
    return [{ agentId,taskId:cut.memoryId,role:'assistant',content:cut.summary + '\nendash://memory/' + cut.memoryId },
      ...messages.slice(cut.through)]
  }

  status(agentId: string) {
    const agent = this.graph.get(agentId)
    const window = this.policies.get(agentId)?.window ?? this.catalog.window(agent.provider,agent.model) ?? 32000
    const recent = this.policies.get(agentId)?.recent ?? 2
    const tokens = this.messages(agentId).reduce((n,m) => n + 4 + Math.ceil(Buffer.byteLength(m.content)/4),0)
    return { agentId,window,recent,tokens,due: tokens >= window*0.7 }
  }

  prepare(agentId: string, switched: boolean) {
    const status = this.status(agentId)
    if (status.tokens >= status.window*0.6) {
      this.events.publish({ type:'agent.notice', agentId, payload:{ agentId,
        notice:notice('context.nearLimit',{ window:status.window,tokens:status.tokens }) } })
    }
    if (switched || status.due) {
      try { this.compact({ agentId, switched }) }
      catch (e) { if (!(e instanceof Rejected && e.key === 'context.tooRecent')) throw e }
    }
  }

  compact({ agentId,summary,switched }: Params<'context.compact'>) {
    const { recent,due } = this.status(agentId)
    if (!due && !switched) throw new Rejected('context.belowThreshold')
    const raw = this.graph.context(agentId)
    const tasks = new Set<string>()
    let through = raw.length
    for (let i = raw.length-1; i >= 0; i--) {
      tasks.add(raw[i]!.taskId)
      if (tasks.size > recent) break
      through = i
    }
    const prior = this.cuts.get(agentId)
    if (through <= (prior?.through ?? 0)) throw new Rejected('context.tooRecent')
    const removed = this.messages(agentId).slice(0,through - raw.length)
    const archive = this.memory.write({ title:'context.archive', importance:0.8,
      content:JSON.stringify(removed,(_,v) => typeof v === 'string' ? scrub(v) : v,2) })
    const extract = removed.filter(m => m.role !== 'tool').map(m => m.content.slice(0,150)).join('\n')
    const size = removed.reduce((n,m) => n + m.content.length,0)
    const budget = Math.max(1,Math.min(700,Math.floor(size/3)))
    const digest = scrub(summary ?? (extract || 'context.archive')).trim().slice(0,budget)
    const payload = { agentId,through,memoryId:archive.id,summary:digest || 'context.archive' }
    this.events.publish({ type:'context.compacted',agentId,payload })
    return payload
  }
}
