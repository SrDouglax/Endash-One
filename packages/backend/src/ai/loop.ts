import { attachmentTypes } from '../providers/attachments.js'
import type { Attachment } from '@endash/protocol'
import { jsonSchema, tool, type ToolSet, type ToolResultPart } from 'ai'
import { z } from 'zod'
import type { Entry, Extensions } from '../extensions/registry.js'
import type { Answer, Invocation } from './contracts.js'
import type { Ledger } from './ledger.js'
import { failure, Rejected } from './errors.js'

const usageSchema = z.object({
  usd: z.number().nonnegative().optional(),
  input: z.int().nonnegative().optional(),
  output: z.int().nonnegative().optional(),
  cached: z.int().nonnegative().optional(),
})

export class ModelLoop {
  constructor(
    private readonly registry: Extensions,
    private readonly ledger: Ledger,
  ) {}

  checkFiles(provider: string, files: Attachment[]) {
    if (!files.length) return
    const supported = attachmentTypes(this.registry.get('provider', provider))
    if (files.some((file) => !supported.includes(file.mediaType))) throw new Rejected('attachments.unsupported')
  }

  private tools(ctx: Invocation) {
    const available = new Map<string, Entry<'tool'>>()
    const tools: ToolSet = {}
    if (!ctx.readOnly || ctx.decideBudget)
      for (const entry of this.registry.list('tool')) {
        const decision = entry.owner === 'endash.tools' && entry.declaration.id === 'budgetdecision'
        if (decision !== !!ctx.decideBudget) continue
        if (entry.agentId && entry.agentId !== ctx.agent.id) continue
        const name =
          entry.owner === 'endash.tools' || entry.agentId ? entry.declaration.id : entry.id.replaceAll('.', '_')
        if (Object.hasOwn(tools, name)) continue
        const types = { json: z.json(), string: z.string(), number: z.number(), boolean: z.boolean() }
        const fields = Object.entries(entry.declaration.input).map(([key, type]) => [key, types[type]])
        const parameters = entry.parameters ?? z.strictObject(Object.fromEntries(fields))
        tools[name] = tool({
          description:
            name === 'delegate'
              ? entry.declaration.description +
                ' Current presets ' +
                JSON.stringify(this.ledger.policy.settings.presets)
              : entry.declaration.description.split('. ')[0],
          inputSchema: entry.rawSchema ? jsonSchema(entry.rawSchema) : parameters,
        })
        available.set(name, entry)
      }
    ctx.tools = tools
    return available
  }

  async run(ctx: Invocation, record: (role: 'assistant' | 'tool', content: string) => void) {
    const { agent, taskId, signal, messages } = ctx
    let previous = 'normal'
    const task = this.ledger.task(taskId)
    const owner = task.sharedBudgetTaskId ? this.ledger.task(task.sharedBudgetTaskId) : task
    let budget = owner.budget
    while (true) {
      await ctx.wait()
      const provider = this.registry.get('provider', agent.provider)
      if (!provider) throw new Rejected('providers.unavailable')
      if (ctx.files?.length && provider.owner !== 'endash.providers') throw new Rejected('attachments.unsupported')
      const available = provider.owner === 'endash.providers' ? this.tools(ctx) : new Map<string, Entry<'tool'>>()
      const level = this.ledger.level(taskId)
      if (!ctx.decideBudget && budget !== owner.budget) {
        budget = owner.budget
        messages.push({ role: 'user', content: 'Budget increased. Remaining ' + owner.remaining + ' ' + owner.unit })
      }
      if (!ctx.decideBudget && level !== 'normal' && level !== previous) {
        const { remaining, unit } = this.ledger.task(taskId)
        messages.push({
          role: 'user',
          content:
            level === 'warning'
              ? 'Budget running low. Remaining ' + remaining + ' ' + unit
              : 'Finish now. Return your final answer without further actions.',
        })
      }
      previous = level
      const input = messages.map((m) => ({
        role: m.role,
        content:
          typeof m.content === 'string'
            ? m.content
            : m.role === 'user'
              ? m.content.map((part) => (part.type === 'text' ? part.text : '')).join('\n')
              : JSON.stringify(m.content),
      }))
      const started = Date.now()
      let answer: Answer | undefined
      let attempted = true
      let last: z.infer<typeof usageSchema> | undefined
      let measured = false
      ctx.reportUsage = (raw) => {
        const parsed = usageSchema.safeParse(raw)
        if (parsed.success) last = parsed.data
      }
      ctx.reportWindows = (rows, baseline = false) => {
        if (this.ledger.windows(taskId, agent.provider, rows, baseline)) measured = true
      }
      try {
        answer = await provider.invoke({ model: agent.model, messages: input }, undefined, ctx)
      } catch (error) {
        if (
          error instanceof Rejected &&
          [
            'attachments.unsupported',
            'providers.missingKey',
            'providers.notInstalled',
            'providers.endpointRequired',
            'shell.sandboxUnavailable',
          ].includes(error.key)
        )
          attempted = false
        throw error
      } finally {
        ctx.reportUsage = undefined
        ctx.reportWindows = undefined
        const usage = usageSchema.safeParse(answer?.usage ?? last ?? {})
        if (attempted)
          this.ledger.record(taskId, agent, usage.data ?? last ?? {}, Math.max(0, Date.now() - started), measured)
      }
      signal.throwIfAborted()
      if (ctx.decideBudget) {
        const [call] = answer.calls ?? []
        const entry = available.get('budgetdecision')
        if (call?.name === 'budgetdecision' && answer.calls?.length === 1 && entry) {
          await entry.invoke(call.input, undefined, ctx)
        }
        return ''
      }
      ctx.nextActions.splice(0, ctx.nextActions.length, ...(answer.calls ?? []).slice(0, 24).map((c) => c.name))
      if (answer.content || answer.calls?.length) record('assistant', answer.content)
      if (provider.owner !== 'endash.providers' && answer.calls?.length) throw new Rejected('permissions.denied')
      const calls = answer.calls ?? []
      const request =
        level === 'warning' && this.ledger.exhausted(taskId) && available.get('requestbudget')?.owner === 'endash.tools'
          ? calls.find((call) => call.name === 'requestbudget')
          : undefined
      const submitted = request && (await this.execute(ctx, request, available.get(request.name)))
      await ctx.wait()
      if (!calls.length || ctx.readOnly) return answer.content
      messages.push({
        role: 'assistant',
        content: [
          ...(answer.content ? [{ type: 'text' as const, text: answer.content }] : []),
          ...calls.map((c) => ({ type: 'tool-call' as const, toolCallId: c.id, toolName: c.name, input: c.input })),
        ],
      })
      const results: ToolResultPart[] = []
      const delegates = calls.every(
        (call) => call.name === 'delegate' && available.get(call.name)?.owner === 'endash.tools',
      )
        ? await Promise.all(calls.map((call) => this.execute(ctx, call, available.get(call.name)).catch(failure)))
        : undefined
      for (const [index, call] of calls.entries()) {
        await ctx.wait()
        const entry = available.get(call.name)
        const result =
          call === request ? submitted : delegates ? delegates[index] : await this.execute(ctx, call, entry)
        record('tool', JSON.stringify({ tool: call.name, result: ctx.sensitiveOutput ? '[redacted]' : result }))
        ctx.sensitiveOutput = false
        if (entry?.owner === 'endash.tools' && call.name === 'finish' && typeof result === 'string') {
          record('assistant', result)
          return result
        }
        results.push({
          type: 'tool-result',
          toolCallId: call.id,
          toolName: call.name,
          output: { type: 'text', value: JSON.stringify({ result, guidance: entry?.declaration.description }) },
        })
      }
      messages.push({ role: 'tool', content: results })
      ctx.nextActions.length = 0
      ctx.refresh()
    }
  }

  private async execute(ctx: Invocation, call: NonNullable<Answer['calls']>[number], entry?: Entry<'tool'>) {
    ctx.activity(call.name, call.id)
    try {
      if (!entry || this.registry.get('tool', entry.id) !== entry) throw new Rejected('tools.unavailable')
      if (
        this.ledger.level(ctx.taskId) === 'overBudget' &&
        !['finish', 'read', 'suggest', 'askparent', 'consult', 'recall', 'search', 'compact'].includes(call.name)
      ) {
        throw new Rejected('usage.heavyActionBlocked')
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
