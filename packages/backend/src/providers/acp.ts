import { Rejected } from '../ai/errors.js'
import { Readable, Writable } from 'node:stream'
import { ClientApp, ndJsonStream, PROTOCOL_VERSION } from '@agentclientprotocol/sdk'
import type { Answer, Invocation } from '../ai/contracts.js'
import { worker } from './worker.js'

export async function acp(
  ctx: Invocation,
  prompt: string,
  path: string,
  sandbox: string[],
  args: string[] = [],
): Promise<Answer> {
  const child = worker(sandbox, path, args)
  const stream = ndJsonStream(Writable.toWeb(child.stdin), Readable.toWeb(child.stdout))
  const answer: Answer = { content: '' }
  const app = new ClientApp()
  app.onRequest('session/request_permission', async ({ params }) => {
    const tool = params.toolCall
    const option = params.options.find((o) => o.kind === 'allow_once')
    const locations = tool.locations ?? []
    let allowed = !ctx.readOnly && !!option
    if (allowed && ['read', 'edit', 'delete', 'move'].includes(tool.kind ?? '')) {
      allowed = locations.length > 0
      for (const file of locations) {
        if (!(await ctx.authorize(tool.kind === 'read' ? 'read' : 'write', file.path))) {
          allowed = false
          break
        }
      }
    } else if (allowed && tool.kind === 'execute') {
      const raw = tool.rawInput as { command?: unknown; cwd?: unknown } | undefined
      allowed =
        typeof raw?.command === 'string' &&
        typeof raw.cwd === 'string' &&
        raw.cwd === ctx.agent.folder &&
        (await ctx.authorize('execute', raw.command, { cwd: raw.cwd }))
    } else allowed = false
    return allowed && option
      ? { outcome: { outcome: 'selected', optionId: option.optionId } }
      : { outcome: { outcome: 'cancelled' } }
  })
  app.onNotification('session/update', ({ params: { update } }) => {
    if (update.sessionUpdate === 'agent_message_chunk' && update.content.type === 'text') {
      answer.content += update.content.text
      ctx.delta(update.content.text)
    }
    if (update.sessionUpdate === 'tool_call') ctx.activity(update.kind ?? 'acp', update.toolCallId)
    if (update.sessionUpdate === 'tool_call_update' && ['completed', 'failed'].includes(update.status ?? '')) {
      ctx.activity(update.kind ?? 'acp', update.toolCallId, update.status === 'completed')
    }
    if (update.sessionUpdate === 'usage_update' && update.cost?.currency === 'USD')
      ctx.reportUsage?.((answer.usage = { usd: update.cost.amount }))
  })
  const connection = app.connect(stream)
  const { agent } = connection
  let sessionId = ''
  const abort = () => {
    if (sessionId) void agent.notify('session/cancel', { sessionId }).catch(() => {})
    connection.close()
    child.kill()
  }
  ctx.signal.addEventListener('abort', abort, { once: true })
  try {
    const init = await agent.request('initialize', { protocolVersion: PROTOCOL_VERSION, clientCapabilities: {} })
    const images = ctx.files?.filter((file) => file.kind === 'image') ?? []
    if (images.length && !init.agentCapabilities?.promptCapabilities?.image)
      throw new Rejected('attachments.unsupported')
    const session = await agent.request('session/new', { cwd: ctx.agent.folder, mcpServers: [] })
    sessionId = session.sessionId
    const model = session.configOptions?.find((c) => c.category === 'model')
    if (model)
      await agent.request('session/set_config_option', { sessionId, configId: model.id, value: ctx.agent.model })
    await agent.request('session/prompt', {
      sessionId,
      prompt: [
        { type: 'text', text: prompt },
        ...images.map((file) => ({
          type: 'image' as const,
          mimeType: file.mediaType,
          data: file.data.toString('base64'),
        })),
      ],
    })
    return answer
  } finally {
    ctx.signal.removeEventListener('abort', abort)
    connection.close()
    child.kill()
  }
}
