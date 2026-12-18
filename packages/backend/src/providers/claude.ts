import { worker } from './worker.js'
import { query } from '@anthropic-ai/claude-agent-sdk'
import type { Answer, Invocation } from '../ai/contracts.js'
import { Rejected } from '../ai/errors.js'

export async function claude(
  ctx: Invocation,
  prompt: string,
  path: string,
  sandbox: string[],
  mcp: { url: string; token: string },
): Promise<Answer> {
  const controller = new AbortController()
  const abort = () => controller.abort()
  ctx.signal.addEventListener('abort', abort, { once: true })
  const answer: Answer = { content: '' }
  try {
    const stream = query({
      prompt,
      options: {
        spawnClaudeCodeProcess: (options) => {
          const child = worker(sandbox, options.command, options.args, options.env)
          const stop = () => {
            child.kill('SIGKILL')
          }
          controller.signal.addEventListener('abort', stop, { once: true })
          child.once('close', () => controller.signal.removeEventListener('abort', stop))
          return child
        },
        pathToClaudeCodeExecutable: path,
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
        env: { PATH: process.env.PATH, HOME: process.env.HOME, LANG: process.env.LANG },
        hooks: {
          PreToolUse: [
            {
              hooks: [
                async (input) => {
                  if (input.hook_event_name !== 'PreToolUse') return {}
                  if (input.tool_name.startsWith('mcp__endash__')) return {}
                  const data = input.tool_input as Record<string, unknown>
                  const target = data.file_path ?? data.url
                  const action =
                    input.tool_name === 'Read' ? 'read' : input.tool_name === 'WebFetch' ? 'network' : 'write'
                  const allowed = !ctx.readOnly && typeof target === 'string' && (await ctx.authorize(action, target))
                  return {
                    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: allowed ? 'allow' : 'deny' },
                  }
                },
              ],
            },
          ],
        },
        canUseTool: async () => ({ behavior: 'deny', message: 'permissions.denied' }),
      },
    })
    for await (const part of stream) {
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
            usd: part.total_cost_usd,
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
  }
}
