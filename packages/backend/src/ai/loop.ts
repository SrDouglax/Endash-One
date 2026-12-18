import { jsonSchema, tool, type ToolSet, type ToolResultPart } from 'ai'
import { z } from 'zod'
import type { Entry, Extensions } from '../extensions/registry.js'
import type { Answer, Invocation } from './contracts.js'
import type { Ledger } from './ledger.js'
import { failure, Rejected } from './errors.js'

const usageSchema = z.object({
  usd: z.number().nonnegative().optional(), input: z.int().nonnegative().optional(),
  output: z.int().nonnegative().optional(), cached: z.int().nonnegative().optional(),
})

export class ModelLoop {
  constructor(private readonly registry: Extensions, private readonly ledger: Ledger) {}

  private tools(ctx: Invocation) {
    const available = new Map<string, Entry<'tool'>>()
    const tools: ToolSet = {}
    if (!ctx.readOnly) for (const entry of this.registry.list('tool')) {
      if (entry.agentId && entry.agentId !== ctx.agent.id) continue
      const name = entry.owner === 'endash.tools' || entry.agentId ? entry.declaration.id : entry.id.replaceAll('.', '_')
      if (Object.hasOwn(tools, name)) continue
      const types = { json: z.json(), string: z.string(), number: z.number(), boolean: z.boolean() }
      const fields = Object.entries(entry.declaration.input).map(([key, type]) => [key, types[type]])
      const parameters = entry.parameters ?? z.strictObject(Object.fromEntries(fields))
      tools[name] = tool({ description: entry.declaration.description.split('. ')[0], inputSchema: entry.rawSchema ? jsonSchema(entry.rawSchema) : parameters })
      available.set(name, entry)
    }
    ctx.tools = tools
    return available
  }

  async run(ctx: Invocation, record: (role: 'assistant' | 'tool', content: string) => void) {
    const { agent, taskId, signal, messages } = ctx
    while (true) {
      await ctx.wait()
      const provider = this.registry.get('provider', agent.provider)
      if (!provider) throw new Rejected('providers.unavailable')
      const available = this.tools(ctx)
      const level = this.ledger.level(taskId)
      if (level !== 'normal') {
        const { remaining } = this.ledger.get(taskId)
        messages.push({ role: 'user', content: level === 'warning'
          ? 'Credit running low. Remaining credits ' + remaining
          : 'Finish now. Return your final answer without further actions.' })
      }
      const input = messages.map(m => ({ role: m.role, content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content) }))
      const started = Date.now()
      const answer = await provider.invoke({ model: agent.model, messages: input }, undefined, ctx)
      const usage = usageSchema.parse(answer.usage ?? {})
      this.ledger.charge(taskId, agent, { ...usage, milliseconds: Date.now() - started })
      signal.throwIfAborted()
      if (answer.content) record('assistant', answer.content)
      await ctx.wait()
      const calls = answer.calls ?? []
      if (!calls.length || ctx.readOnly) return answer.content
      messages.push({ role: 'assistant', content: [
        ...(answer.content ? [{ type: 'text' as const, text: answer.content }] : []),
        ...calls.map(c => ({ type: 'tool-call' as const, toolCallId: c.id, toolName: c.name, input: c.input })),
      ] })
      const results: ToolResultPart[] = []
      for (const call of calls) {
        await ctx.wait()
        const entry = available.get(call.name)
        const result = await this.execute(ctx, call, entry)
        record('tool', JSON.stringify({ tool: call.name, result }))
        if (entry?.owner === 'endash.tools' && call.name === 'finish' && typeof result === 'string') {
          record('assistant', result)
          return result
        }
        results.push({ type: 'tool-result', toolCallId: call.id, toolName: call.name,
          output: { type: 'text', value: JSON.stringify({ result, guidance:entry?.declaration.description }) } })
      }
      messages.push({ role: 'tool', content: results })
    }
  }

  private async execute(ctx: Invocation, call: NonNullable<Answer['calls']>[number], entry?: Entry<'tool'>) {
    ctx.activity(call.name, call.id)
    try {
      if (!entry || this.registry.get('tool', entry.id) !== entry) throw new Rejected('tools.unavailable')
      if (this.ledger.level(ctx.taskId) === 'overBudget' && !['finish','read','suggest','askparent','consult','recall','search','compact'].includes(call.name)) {
        throw new Rejected('credits.heavyActionBlocked')
      }
      const result = await entry.invoke(call.input, undefined, ctx)
      ctx.activity(call.name, call.id, true)
      return result
    } catch (error) {
      ctx.activity(call.name, call.id, false)
      ctx.signal.throwIfAborted()
      return failure(error)
    }
  }
}
