import { bwrap, systemPath, type Sandbox } from '../core/sandbox.js'
import { executable } from '../providers/worker.js'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { Params, Result, ServerConfig } from '@endash/protocol'
import type { Json } from '@endash/plugin-sdk'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { EventBus } from '../events.js'
import type { Invocation } from '../ai/contracts.js'
import type { Graph } from '../ai/graph.js'
import type { ProtectedCore } from '../core/index.js'
import type { Extensions } from '../extensions/registry.js'
import { Rejected } from '../ai/errors.js'
import { scrub } from '../privacy.js'

type Connection = Result<'mcp.connect'> & { client: Client; owner: string; server: ServerConfig }

export class Hub {
  private readonly connections = new Map<string, Connection>()
  private readonly abort = new AbortController()

  constructor(
    private readonly graph: Graph,
    private readonly core: ProtectedCore,
    private readonly registry: Extensions,
    private readonly events: EventBus,
    private readonly sandbox: Sandbox,
  ) {
    events.subscribe(0, (event) => {
      if (event.type !== 'agent.deleted') return
      for (const item of this.list()) {
        if (item.agentId === event.payload.agentId) void this.disconnect(item)
      }
    })
  }

  private async authorize(agentId: string, server: ServerConfig, tool?: string, ctx?: Invocation) {
    this.graph.get(agentId)
    const request =
      server.transport === 'http'
        ? { agentId, action: 'network' as const, target: server.url }
        : {
            agentId,
            action: 'execute' as const,
            target: [server.command, ...server.args, tool].filter(Boolean).join(' '),
          }
    if (ctx) {
      if (!(await ctx.authorize(request.action, request.target))) throw new Rejected('permissions.denied')
      return
    }
    const decision = this.core.permissions.check(request)
    const ask = decision === 'ask' || (!tool && this.graph.get(agentId).mode !== 'full')
    if (
      decision === 'deny' ||
      (ask && !(await this.core.approvals.ask(request, this.abort.signal))) ||
      this.core.permissions.check(request) === 'deny'
    ) {
      throw new Rejected('permissions.denied')
    }
  }

  private async stdio(agentId: string, server: Extract<ServerConfig, { transport: 'stdio' }>) {
    const agent = this.graph.get(agentId)
    const binary = executable(server.command)
    if (!binary) throw new Rejected('tools.unavailable')
    const args = await this.sandbox.command(agent, agent.folder, { worker: binary, readOnly: true })
    return new StdioClientTransport({
      command: bwrap,
      args: [...args, binary, ...server.args],
      stderr: 'ignore',
      env: { PATH: systemPath, HOME: '/tmp' },
    })
  }

  async connect({ agentId, name, server }: Params<'mcp.connect'>) {
    if (scrub(JSON.stringify(server)) !== JSON.stringify(server)) throw new Rejected('mcp.credentialsUnsupported')
    if (server.transport === 'http') {
      const url = new URL(server.url)
      if (url.username || url.password || url.search || !['http:', 'https:'].includes(url.protocol)) {
        throw new Rejected('mcp.invalidURL')
      }
    }
    await this.authorize(agentId, server)
    const key = agentId + '/' + name
    const owner = 'endash.mcp.' + randomUUID()
    const client = new Client({ name: 'endash', version: '1.0.0' })
    const transport =
      server.transport === 'stdio'
        ? await this.stdio(agentId, server)
        : new StreamableHTTPClientTransport(new URL(server.url), { requestInit: { redirect: 'error' } })
    try {
      await client.connect(transport)
      const descriptors = []
      let cursor: string | undefined
      do {
        const page = await client.listTools({ cursor })
        descriptors.push(...page.tools)
        cursor = page.nextCursor
      } while (cursor)
      if (this.connections.has(key)) await this.disconnect({ agentId, name })
      const info = { name, agentId, tools: descriptors.map((t) => t.name) }
      this.registry.add('mcp', {
        owner,
        id: owner,
        declaration: { kind: 'mcp', id: name, description: 'mcp.external', tools: info.tools },
        invoke: async ({ tool, arguments: args }, _, ctx) => {
          if (!info.tools.includes(tool)) throw new Rejected('mcp.unknownTool')
          await this.authorize(agentId, server, tool, ctx)
          const result = await client.callTool({ name: tool, arguments: args }, undefined, {
            signal: ctx?.signal ?? this.abort.signal,
          })
          return z.json().parse(result.content)
        },
      })
      for (const [index, descriptor] of descriptors.entries()) {
        this.registry.add('tool', {
          owner,
          id: owner + '.' + index,
          agentId,
          rawSchema: descriptor.inputSchema,
          declaration: {
            kind: 'tool',
            id: name + '_' + descriptor.name,
            description: descriptor.description || descriptor.name,
            input: {},
          },
          invoke: (args, _, ctx) => this.invoke(owner, descriptor.name, args, ctx),
        })
      }
      this.connections.set(key, { ...info, client, owner, server })
      this.events.publish({ type: 'mcp.connected', agentId, payload: info })
      return info
    } catch (error) {
      this.registry.remove(owner)
      await client.close()
      throw error
    }
  }

  private async invoke(owner: string, tool: string, args: Record<string, Json>, ctx?: Invocation) {
    const entry = this.registry.get('mcp', owner)
    const item = [...this.connections.values()].find((c) => c.owner === owner)
    if (!entry || !item) throw new Rejected('mcp.disconnected')
    const result = await entry.invoke({ tool, arguments: args }, undefined, ctx)
    const { agentId, name } = item
    this.events.publish({ type: 'mcp.invoked', agentId, payload: { agentId, name, tool } })
    return result
  }

  call({ agentId, name, tool, arguments: args }: Params<'mcp.call'>) {
    const item = this.connections.get(agentId + '/' + name)
    if (!item) throw new Rejected('mcp.disconnected')
    return this.invoke(item.owner, tool, args)
  }

  list() {
    return [...this.connections.values()].map(({ agentId, name, tools }) => ({ agentId, name, tools }))
  }

  async disconnect({ agentId, name }: Params<'mcp.disconnect'>) {
    const key = agentId + '/' + name
    const item = this.connections.get(key)
    if (!item) return
    this.connections.delete(key)
    this.registry.remove(item.owner)
    await item.client.close()
    this.events.publish({ type: 'mcp.disconnected', agentId, payload: { agentId, name } })
  }

  async close() {
    this.abort.abort()
    await Promise.allSettled(this.list().map((item) => this.disconnect(item)))
  }
}
