import { codexWindows, CodexRateRead } from './windows.js'
import { createInterface } from 'node:readline'
import { z } from 'zod'
import { Rejected } from '../ai/errors.js'
import { AgentStyle } from './style.js'
import type { Answer, Invocation } from '../ai/contracts.js'
import type { HarnessWorker } from './worker.js'

const packet = z.object({
  id: z.union([z.number(), z.string()]).optional(),
  method: z.string().optional(),
  error: z.unknown().optional(),
  result: z.unknown().optional(),
  params: z.record(z.string(), z.unknown()).optional(),
})
const threadResult = z.object({ thread: z.object({ id: z.string() }) })
const itemSchema = z.object({
  type: z.string(),
  id: z.string(),
  text: z.string().optional(),
  status: z.string().optional(),
})
const tokens = z.object({
  total: z.object({ inputTokens: z.number(), outputTokens: z.number(), cachedInputTokens: z.number() }),
})

export async function codex(
  ctx: Invocation,
  prompt: string,
  worker: HarnessWorker,
  mcp: { url: string; token: string },
  nativeWrites: boolean,
): Promise<Answer> {
  const folder = ctx.agent.folder
  const full = ctx.agent.mode === 'full'
  const writable = nativeWrites && (full || ctx.agent.mode === 'folder')
  const sandboxPolicy = writable
    ? {
        type: 'workspaceWrite',
        writableRoots: [folder],
        networkAccess: full,
        excludeTmpdirEnvVar: true,
        excludeSlashTmp: true,
      }
    : { type: 'readOnly', networkAccess: false }
  const approvalPolicy = full ? 'never' : 'on-request'
  const child = worker.spawn(['app-server'], { ENDASH_MCP_TOKEN: mcp.token })
  const send = (message: object) => child.stdin.write(JSON.stringify(message) + '\n')
  const lines = createInterface({ input: child.stdout })
  const answer: Answer = { content: '' }
  let threadId = ''
  let turnId = ''
  const read = new CodexRateRead(send, () => {
    send({
      id: 2,
      method: 'thread/start',
      params: {
        model: ctx.agent.model,
        cwd: ctx.agent.folder,
        ephemeral: true,
        developerInstructions: AgentStyle.for(ctx.agent, ctx.readOnly),
        sandbox: writable ? 'workspace-write' : 'read-only',
        approvalPolicy,
        config: {
          web_search: 'disabled',
          features: { shell_tool: writable, multi_agent: false, multi_agent_v2: false },
          projects: { [folder]: { trust_level: 'untrusted' } },
          mcp_servers: {
            endash: {
              url: mcp.url,
              bearer_token_env_var: 'ENDASH_MCP_TOKEN',
              enabled: true,
              default_tools_approval_mode: 'approve',
            },
          },
        },
      },
    })
  })
  const abort = () => {
    if (turnId) send({ method: 'turn/interrupt', id: 4, params: { threadId, turnId } })
    child.kill()
  }
  ctx.signal.addEventListener('abort', abort, { once: true })
  try {
    send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'endash_one', version: '0.0.0' } } })
    for await (const line of lines) {
      const { method, id, error, result, params = {} } = packet.parse(JSON.parse(line))
      const baseline = !method && id === read.id
      if (method === 'account/rateLimits/updated' || baseline) {
        const windows = codexWindows(result ?? params)
        if (windows.length && (!baseline || read.pending)) ctx.reportWindows?.(windows, baseline || !turnId)
        if (baseline) read.finish()
        continue
      }
      await ctx.wait()
      if (error) throw new Rejected('providers.codexFailed')
      if (method && id !== undefined) {
        if (method === 'item/commandExecution/requestApproval') {
          const command = params.command
          const allowed =
            writable &&
            !ctx.readOnly &&
            params.cwd === folder &&
            !params.additionalPermissions &&
            typeof command === 'string' &&
            /^(pwd|ls|git status)$/.test(command) &&
            (await ctx.authorize('execute', command, { cwd: folder }))
          send({ id, result: { decision: allowed ? 'accept' : 'decline' } })
        } else if (method === 'item/fileChange/requestApproval') {
          send({ id, result: { decision: 'decline' } })
        } else if (method === 'mcpServer/elicitation/request') {
          const endash = params.serverName === 'endash'
          send({ id, result: endash ? { action: 'accept', content: {} } : { action: 'decline', content: null } })
        } else {
          process.stderr.write(JSON.stringify({ level: 'error', message: 'Codex request denied', method }) + '\n')
          send({ id, error: { code: -32601, message: 'permissions.denied' } })
        }
      } else if (id === 1) {
        send({ method: 'initialized' })
        read.start()
      } else if (id === 2) {
        threadId = threadResult.parse(result).thread.id
        send({
          id: 3,
          method: 'turn/start',
          params: {
            threadId,
            sandboxPolicy,
            approvalPolicy,
            input: [
              { type: 'text', text: prompt, text_elements: [] },
              ...(ctx.files ?? [])
                .filter((f) => f.kind === 'image')
                .map((file) => ({
                  type: 'image',
                  url: 'data:' + file.mediaType + ';base64,' + file.data.toString('base64'),
                })),
            ],
          },
        })
      } else if (id === 3) {
        turnId = z.object({ turn: z.object({ id: z.string() }) }).parse(result).turn.id
      } else if (method === 'item/agentMessage/delta' && typeof params.delta === 'string') {
        ctx.delta(params.delta)
      } else if (method === 'item/started' || method === 'item/completed') {
        const item = itemSchema.parse(params.item)
        if (item.type === 'agentMessage' && item.text) answer.content = item.text
        if (['commandExecution', 'fileChange', 'mcpToolCall', 'webSearch'].includes(item.type)) {
          ctx.activity(item.type, item.id, method === 'item/started' ? undefined : item.status !== 'failed')
        }
      } else if (method === 'thread/tokenUsage/updated') {
        const u = tokens.parse(params.tokenUsage).total
        ctx.reportUsage?.(
          (answer.usage = { input: u.inputTokens, output: u.outputTokens, cached: u.cachedInputTokens }),
        )
      } else if (method === 'turn/completed') {
        if (z.object({ status: z.string() }).parse(params.turn).status !== 'completed')
          throw new Rejected('providers.codexFailed')
        return answer
      }
    }
    throw new Rejected('providers.workerExited')
  } finally {
    ctx.signal.removeEventListener('abort', abort)
    read.close()
    lines.close()
    child.kill()
  }
}
