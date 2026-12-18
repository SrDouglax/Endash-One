import { claudeEvent, claudeWindows, claudeReport } from './windows.js'
import { systemPath } from '../core/sandbox.js'
import type { HarnessWorker } from './worker.js'
import { query, type SDKUserMessage, type HookCallback } from '@anthropic-ai/claude-agent-sdk'
import type { Answer, Invocation } from '../ai/contracts.js'
import { Rejected } from '../ai/errors.js'

type BeginWrite = () => Promise<() => Promise<void>>

class ClaudePermissions {
  private readonly writes = new Map<string, () => Promise<void>>()
  private readonly decisions = new Map<string, { identity: string; result: Promise<boolean> }>()
  private closed = false

  constructor(
    private readonly ctx: Invocation,
    private readonly begin: BeginWrite,
  ) {}

  check(id: string, name: string, input: unknown) {
    if (
      this.closed ||
      this.ctx.signal.aborted ||
      (this.ctx.readOnly && !(this.ctx.decideBudget && name === 'mcp__endash__budgetdecision')) ||
      !id
    )
      return Promise.resolve(false)
    const identity = JSON.stringify([name, input])
    const prior = this.decisions.get(id)
    if (prior) return prior.identity === identity ? prior.result : Promise.resolve(false)
    const result = this.authorize(id, name, input).catch(() => false)
    this.decisions.set(id, { identity, result })
    return result
  }

  private async authorize(id: string, name: string, input: unknown) {
    if (name.startsWith('mcp__endash__')) return true
    if (!input || typeof input !== 'object') return false
    const { file_path: path, url } = input as Record<string, unknown>
    if (name === 'WebFetch') return typeof url === 'string' && this.ctx.authorize('network', url)
    if (typeof path !== 'string' || !path) return false
    if (name === 'Read') return this.ctx.authorize('read', path)
    if (name !== 'Edit' && name !== 'Write') return false
    if (name === 'Edit' && !(await this.ctx.authorize('read', path))) return false
    if (!(await this.ctx.authorize('write', path))) return false
    const finish = await this.begin()
    if (this.closed || this.ctx.signal.aborted) {
      await finish()
      return false
    }
    this.writes.set(id, finish)
    return true
  }

  readonly after: HookCallback = async (input) => {
    if (input.hook_event_name === 'PostToolUse' || input.hook_event_name === 'PostToolUseFailure') {
      this.decisions.delete(input.tool_use_id)
      const finish = this.writes.get(input.tool_use_id)
      this.writes.delete(input.tool_use_id)
      await finish?.()
    }
    return {}
  }

  async close() {
    this.closed = true
    await Promise.all([...this.writes.values()].map((finish) => finish()))
    this.writes.clear()
    this.decisions.clear()
  }
}

async function* multimodal(ctx: Invocation, prompt: string): AsyncGenerator<SDKUserMessage> {
  const content: Array<Exclude<SDKUserMessage['message']['content'], string>[number]> = [{ type: 'text', text: prompt }]
  for (const file of ctx.files ?? []) {
    if (file.mediaType === 'text/plain') continue
    const data = file.data.toString('base64')
    const media_type = file.mediaType
    if (media_type === 'application/pdf')
      content.push({ type: 'document', source: { type: 'base64', media_type, data } })
    else if (
      media_type === 'image/png' ||
      media_type === 'image/jpeg' ||
      media_type === 'image/webp' ||
      media_type === 'image/gif'
    )
      content.push({ type: 'image', source: { type: 'base64', media_type, data } })
    else throw new Rejected('attachments.unsupported')
  }
  yield { type: 'user', parent_tool_use_id: null, message: { role: 'user', content } }
}

export async function claude(
  ctx: Invocation,
  prompt: string,
  worker: HarnessWorker,
  mcp: { url: string; token: string },
  beginWrite: BeginWrite,
): Promise<Answer> {
  const permissions = new ClaudePermissions(ctx, beginWrite)
  const controller = new AbortController()
  const abort = () => controller.abort()
  ctx.signal.addEventListener('abort', abort, { once: true })
  const answer: Answer = { content: '' }
  try {
    const stream = query({
      prompt: ctx.files?.some((f) => f.mediaType !== 'text/plain') ? multimodal(ctx, prompt) : prompt,
      options: {
        spawnClaudeCodeProcess: (options) => {
          const child = worker.spawn(options.args, options.env, options.command)
          const stop = () => {
            child.kill('SIGKILL')
          }
          controller.signal.addEventListener('abort', stop, { once: true })
          child.once('close', () => controller.signal.removeEventListener('abort', stop))
          return child
        },
        pathToClaudeCodeExecutable: worker.path,
        cwd: ctx.agent.folder,
        model: ctx.agent.model,
        abortController: controller,
        permissionMode: 'default',
        includePartialMessages: true,
        tools: ctx.readOnly ? [] : ['Read', 'Edit', 'Write', 'WebFetch'],
        settingSources: [],
        mcpServers: { endash: { type: 'http', url: mcp.url, headers: { Authorization: 'Bearer ' + mcp.token } } },
        allowedTools: ['mcp__endash__*'],
        strictMcpConfig: true,
        persistSession: false,
        env: { PATH: systemPath, HOME: process.env.HOME, LANG: process.env.LANG },
        hooks: {
          PreToolUse: [
            {
              hooks: [
                async (input) => {
                  if (input.hook_event_name !== 'PreToolUse') return {}
                  const allowed = await permissions.check(input.tool_use_id, input.tool_name, input.tool_input)
                  return {
                    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: allowed ? 'allow' : 'deny' },
                  }
                },
              ],
            },
          ],
          PostToolUse: [{ hooks: [permissions.after] }],
          PostToolUseFailure: [{ hooks: [permissions.after] }],
        },
        canUseTool: async (name, input, { toolUseID }) =>
          (await permissions.check(toolUseID, name, input))
            ? { behavior: 'allow', updatedInput: input }
            : { behavior: 'deny', message: 'permissions.denied' },
      },
    })
    for await (const part of stream) {
      if (part.type === 'rate_limit_event') ctx.reportWindows?.(claudeEvent(part.rate_limit_info))
      if (part.type === 'assistant' && part.usage_report) ctx.reportWindows?.(claudeReport(part.usage_report))
      if (part.type === 'result') ctx.reportWindows?.(await claudeWindows(stream))
      await ctx.wait()
      if (part.type === 'stream_event') {
        const e = part.event
        if (e.type === 'content_block_delta' && e.delta.type === 'text_delta') ctx.delta(e.delta.text)
        if (e.type === 'content_block_start' && e.content_block.type === 'tool_use') {
          ctx.activity(e.content_block.name, e.content_block.id)
        }
      }
      if (part.type === 'user') {
        for (const item of part.message.content) {
          if (typeof item !== 'string' && item.type === 'tool_result')
            ctx.activity('claude', item.tool_use_id, !item.is_error)
        }
      }
      if (part.type === 'result') {
        ctx.reportUsage?.(
          (answer.usage = {
            input: part.usage.input_tokens,
            output: part.usage.output_tokens,
          }),
        )
        if (part.subtype !== 'success' || part.is_error) throw new Rejected('providers.claudeFailed')
        answer.content = part.result
      }
    }
    return answer
  } finally {
    ctx.signal.removeEventListener('abort', abort)
    abort()
    await permissions.close()
  }
}
