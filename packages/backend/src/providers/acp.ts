import { Rejected } from '../ai/errors.js'
import { Readable, Writable } from 'node:stream'
import { type McpServer, type PromptRequest, ClientApp, ndJsonStream, PROTOCOL_VERSION } from '@agentclientprotocol/sdk'
import type { Answer, Invocation } from '../ai/contracts.js'
import type { HarnessWorker } from './worker.js'

function field(input: unknown, keys: string[]) {
  if (!input || typeof input !== 'object') return
  const values = new Set(keys.filter((key) => Object.hasOwn(input, key)).map((key) => Reflect.get(input, key)))
  const [value] = values
  if (values.size === 1 && typeof value === 'string' && value.trim()) return value
}

export async function acp(
  ctx: Invocation,
  prompt: string,
  worker: HarnessWorker,
  args: string[] = [],
  endash?: { url: string; token: string },
): Promise<Answer> {
  const child = worker.spawn(args)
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
      const command = field(
        tool.rawInput,
        endash ? ['command', 'command_line', 'CommandLine', 'commandLine'] : ['command'],
      )
      const cwd = field(
        tool.rawInput,
        endash ? ['cwd', 'Cwd', 'workingDir', 'working_dir', 'WorkingDirectory'] : ['cwd'],
      )
      allowed =
        typeof command === 'string' && cwd === ctx.agent.folder && (await ctx.authorize('execute', command, { cwd }))
    } else if (allowed && endash && tool.kind === 'fetch') {
      const url = field(tool.rawInput, ['url', 'Url', 'URL'])
      allowed = !!url && /^https?:\/\//i.test(url) && (await ctx.authorize('network', url))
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
    const mcpServers: McpServer[] =
      endash && init.agentCapabilities?.mcpCapabilities?.http
        ? [
            {
              type: 'http' as const,
              name: 'endash',
              url: endash.url,
              headers: [{ name: 'Authorization', value: 'Bearer ' + endash.token }],
            },
          ]
        : []
    const session = await agent.request('session/new', { cwd: ctx.agent.folder, mcpServers })
    sessionId = session.sessionId
    if (endash && session.modes?.availableModes.some((mode) => mode.id === 'default'))
      await agent.request('session/set_mode', { sessionId, modeId: 'default' })
    const model = session.configOptions?.find((c) => c.category === 'model' || c.id === 'model')
    if (endash && !model) throw new Rejected('providers.modelRequired')
    if (model)
      await agent.request('session/set_config_option', { sessionId, configId: model.id, value: ctx.agent.model })
    const request: PromptRequest = {
      sessionId,
      prompt: [
        { type: 'text', text: prompt },
        ...images.map((file) => ({
          type: 'image' as const,
          mimeType: file.mediaType,
          data: file.data.toString('base64'),
        })),
      ],
    }
    const result = await agent.request('session/prompt', request)
    if (endash && result.stopReason === 'cancelled') throw new Rejected('providers.requestFailed')
    return answer
  } finally {
    ctx.signal.removeEventListener('abort', abort)
    connection.close()
    child.kill()
  }
}
