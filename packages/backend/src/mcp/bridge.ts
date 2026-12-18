import { createServer } from 'node:http'
import { timingSafeEqual, randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import type { Invocation } from '../ai/contracts.js'
import type { Extensions } from '../extensions/registry.js'
import { Rejected } from '../ai/errors.js'

export async function bridge(ctx: Invocation, registry: Extensions, workspaceTools = false) {
  const token = randomBytes(32).toString('hex')
  const server = createServer(async (req, res) => {
    const expected = Buffer.from('Bearer ' + token)
    const actual = Buffer.from(req.headers.authorization ?? '')
    if (
      actual.length !== expected.length ||
      !timingSafeEqual(actual, expected) ||
      req.headers.origin ||
      req.url !== '/mcp'
    ) {
      res.writeHead(403).end()
      return
    }
    const mcp = new Server({ name: 'endash', version: '1.0.0' }, { capabilities: { tools: {} } })
    const tools = () =>
      registry
        .list('tool')
        .filter(
          (entry) =>
            entry.owner === 'endash.tools' &&
            (ctx.decideBudget
              ? entry.declaration.id === 'budgetdecision'
              : !ctx.readOnly &&
                [
                  ...(workspaceTools ? ['read', 'write', 'edit', 'shell'] : []),
                  'remember',
                  'search',
                  'recall',
                  'forget',
                  'delegate',
                  'askparent',
                  'consult',
                  'connect',
                  'models',
                  'deleteagent',
                  'team',
                  'compact',
                  'skills',
                  'skill',
                  'grant',
                  'requestbudget',
                ].includes(entry.declaration.id)),
        )
    mcp.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: tools().map((t) => ({
        name: t.declaration.id,
        description: t.declaration.description,
        inputSchema: { ...z.toJSONSchema(t.parameters!), type: 'object' as const },
      })),
    }))
    mcp.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
      await ctx.wait()
      const tool = tools().find((t) => t.declaration.id === params.name)
      if (!tool) throw new Rejected('tools.unavailable')
      try {
        const value = await tool.invoke(z.record(z.string(), z.json()).parse(params.arguments ?? {}), undefined, ctx)
        return { content: [{ type: 'text', text: JSON.stringify(value) }] }
      } catch (error) {
        const reason =
          error instanceof z.ZodError
            ? 'Invalid arguments: ' + error.issues.map((issue) => issue.path.join('.') + ' ' + issue.message).join('; ')
            : error instanceof Error
              ? error.message
              : String(error)
        process.stderr.write(JSON.stringify({ level: 'error', message: 'Tool failed', tool: params.name, reason }) + '\n')
        return { isError: true, content: [{ type: 'text', text: params.name + ' failed: ' + reason }] }
      }
    })
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
    res.once('close', () => void mcp.close())
    try {
      await mcp.connect(transport)
      await transport.handleRequest(req, res)
    } catch {
      if (!res.headersSent) res.writeHead(500)
      res.end()
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Rejected('mcp.startFailed')
  return {
    url: 'http://127.0.0.1:' + address.port + '/mcp',
    token,
    close() {
      server.close()
      server.closeAllConnections()
    },
  }
}
