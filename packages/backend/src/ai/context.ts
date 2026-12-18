import { nextRevision } from '../revision.js'
import type { Upload } from '../store/composer.js'
import type { ModelMessage, UserModelMessage } from 'ai'
import type { AgentMessage, Params, Result } from '@endash/protocol'
import type { EventBus } from '../events.js'
import type { Memory } from '../memory/engine.js'
import type { Catalog } from '../providers/setup/catalog.js'
import { scrub } from '../privacy.js'
import type { Graph } from './graph.js'
import { notice, Rejected } from './errors.js'

export class ContextManager {
  private readonly policies = new Map<string, Params<'context.configure'>>()
  private readonly cuts = new Map<string, Result<'context.compact'>>()

  constructor(
    private readonly graph: Graph,
    private readonly memory: Memory,
    private readonly events: EventBus,
    private readonly catalog: Catalog,
  ) {
    events.subscribe(0, (e) => {
      if (e.type === 'context.configured') this.policies.set(e.payload.agentId, e.payload)
      if (e.type === 'context.compacted') this.cuts.set(e.payload.agentId, e.payload)
    })
  }

  configure(input: Params<'context.configure'>) {
    this.graph.get(input.agentId)
    this.events.publish({
      type: 'context.configured',
      agentId: input.agentId,
      payload: { ...input, revision: nextRevision(this.policies.get(input.agentId)?.revision, input.revision) },
    })
  }

  messages(agentId: string): AgentMessage[] {
    const cut = this.cuts.get(agentId)
    const messages = this.graph.context(agentId)
    if (!cut) return messages.slice()
    return [
      { agentId, taskId: cut.memoryId, role: 'assistant', content: cut.summary + '\nendash://memory/' + cut.memoryId },
      ...messages,
    ]
  }

  private parts(message: AgentMessage, files: Upload[]): UserModelMessage {
    const content: Exclude<UserModelMessage['content'], string> = []
    if (message.content) content.push({ type: 'text', text: message.content })
    for (const file of files) {
      const { data, name, mediaType } = file
      if (mediaType === 'text/plain')
        content.push({ type: 'text', text: JSON.stringify({ filename: name, text: scrub(data.toString('utf8')) }) })
      else content.push({ type: 'file', data, mediaType, filename: name })
    }
    return { role: 'user', content }
  }

  prompt(agentId: string, taskId: string, files?: Upload[]): ModelMessage[] {
    return this.messages(agentId)
      .filter((m) => m.content || m.notice || m.attachments?.length)
      .map((message) =>
        message.taskId === taskId && message.attachments?.length && files?.length
          ? this.parts(message, files)
          : {
              role: message.role === 'tool' ? 'assistant' : message.role,
              content: message.notice
                ? JSON.stringify({ content: message.content, notice: message.notice })
                : message.content || JSON.stringify(message.attachments?.map((f) => f.name) ?? []),
            },
      )
  }

  status(agentId: string) {
    const agent = this.graph.get(agentId)
    const window = this.policies.get(agentId)?.window ?? this.catalog.window(agent.provider, agent.model) ?? 32000
    const recent = this.policies.get(agentId)?.recent ?? 2
    const tokens = this.messages(agentId).reduce((n, m) => n + 4 + Math.ceil(Buffer.byteLength(m.content) / 4), 0)
    return {
      agentId,
      revision: this.policies.get(agentId)?.revision ?? 0,
      window,
      recent,
      tokens,
      due: tokens >= window * 0.7,
    }
  }

  prepare(agentId: string, switched: boolean) {
    const status = this.status(agentId)
    if (status.tokens >= status.window * 0.6) {
      this.events.publish({
        type: 'agent.notice',
        agentId,
        payload: { agentId, notice: notice('context.nearLimit', { window: status.window, tokens: status.tokens }) },
      })
    }
    if (switched || status.due) {
      try {
        return this.compact({ agentId, switched })
      } catch (e) {
        if (!(e instanceof Rejected && e.key === 'context.tooRecent')) throw e
      }
    }
  }

  compact({ agentId, summary, switched }: Params<'context.compact'>) {
    const { recent, due } = this.status(agentId)
    if (!due && !switched) throw new Rejected('context.belowThreshold')
    const raw = this.graph.context(agentId)
    let turns = 0
    let through = raw.length
    for (let i = raw.length - 1; i >= 0; i--) {
      const next = raw[i + 1]
      if (next && (raw[i]!.taskId !== next.taskId || (raw[i]!.role === 'tool' && next.role === 'assistant'))) turns++
      if (turns >= recent) break
      through = i
    }
    if (through <= 0) throw new Rejected('context.tooRecent')
    const removed = this.messages(agentId).slice(0, through - raw.length)
    const archive = this.memory.write({
      title: 'context.archive',
      importance: 0.8,
      content: JSON.stringify(removed, (_, v) => (typeof v === 'string' ? scrub(v) : v), 2),
    })
    const extract = removed
      .filter((m) => m.role !== 'tool')
      .map((m) => m.content.slice(0, 150))
      .join('\n')
    const size = removed.reduce((n, m) => n + m.content.length, 0)
    const budget = Math.max(1, Math.min(700, Math.floor(size / 3)))
    const digest = scrub(summary ?? (extract || 'context.archive'))
      .trim()
      .slice(0, budget)
    const payload = {
      agentId,
      through: this.graph.offset(agentId) + through,
      memoryId: archive.id,
      summary: digest || 'context.archive',
    }
    this.events.publish({ type: 'context.compacted', agentId, payload })
    return payload
  }
}
