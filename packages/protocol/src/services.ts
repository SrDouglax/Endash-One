import { z } from 'zod'

const obj = z.strictObject
const text = z.string().min(1)
const id = z.uuid()
const count = z.int().nonnegative()
const agent = obj({ agentId: text })
const target = obj({ id })
const empty = obj({})
const ok = z.literal(true)
const relation = obj({ from: text, type: text, to: text })
export const memoryInput = obj({
  id: id.optional(),
  content: text,
  title: text.optional(),
  entities: z.array(text).optional(),
  relations: z.array(relation).optional(),
  importance: z.number().min(0).max(1).optional(),
  expires: z.iso.datetime().optional(),
  supersedes: id.optional(),
})
export const memoryRecord = obj({
  version: z.literal(2),
  id,
  revision: id,
  title: text,
  content: text,
  updated: z.iso.datetime(),
  entities: z.array(text),
  relations: z.array(relation),
  importance: z.number(),
  expires: z.iso.datetime().optional(),
  supersedes: id.optional(),
})
const embedding = obj({ provider: text, model: text, endpoint: z.url().optional() }).nullable()
const context = agent.extend({
  revision: count.optional(),
  window: z.int().positive(),
  recent: z.int().positive().max(50),
})
const compact = agent.extend({ through: count, summary: text, memoryId: id })
const workspace = obj({
  id,
  taskId: text,
  agentId: text,
  folder: text,
  source: text,
  root: text,
  branch: text,
  base: text,
  state: z.enum(['active', 'pending', 'available', 'merged', 'rejected']),
})
const checkpoint = obj({ id, path: text, agentId: text, taskId: text, existed: z.boolean(), timestamp: text })
const source = z.enum(['claude', 'codex', 't3'])
const importKind = z.enum([
  'settings',
  'keybindings',
  'theme',
  'database',
  'instructions',
  'skill',
  'memory',
  'configuration',
  'session',
])
const itemId = z.string().regex(/^[a-f0-9]{64}$/)
const importItem = obj({ id: itemId, kind: importKind, name: text, scope: z.enum(['home', 'project']) })
const importSource = obj({ source, agentId: text.optional() })
const report = obj({ source, version: count, counts: z.record(z.string(), count), imported: count, skipped: count })
const progress = obj({
  operation: id,
  source,
  agentId: text.optional(),
  action: z.enum(['preview', 'run', 'mcp']),
  phase: z.enum(['started', 'running', 'completed', 'cancelled', 'failed', 'timeout']),
  processed: count,
  imported: count,
  skipped: count,
})
const server = z.discriminatedUnion('transport', [
  obj({ transport: z.literal('stdio'), command: text, args: z.array(z.string()) }),
  obj({ transport: z.literal('http'), url: z.url() }),
])
const connection = agent.extend({ name: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/) })
const connected = connection.extend({ tools: z.array(text) })
const endpoint = z.url().refine((value) => {
  const url = new URL(value)
  return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash
})
const settings = obj({ revision: count.optional(), enabled: z.boolean(), endpoint: endpoint.nullable() })
const bundle = obj({ id, folder: text })
export const serviceEvents = {
  'memory.changed': obj({ id, revision: id.nullable(), action: z.enum(['write', 'forget', 'undo']) }),
  'memory.rebuilt': obj({ count }),
  'memory.embedding': obj({ embedding, revision: count.optional() }),
  'context.configured': context,
  'context.compacted': compact,
  'workspace.changed': workspace,
  'workspace.prepared': target,
  'checkpoint.created': checkpoint,
  'checkpoint.restored': target,
  'mcp.connected': connected,
  'mcp.disconnected': connection,
  'mcp.invoked': connection.extend({ tool: text }),
  'import.progress': progress,
  'import.completed': report,
  'instructions.generated': agent.extend({ files: z.array(text) }),
  'telemetry.settings': settings,
  'feedback.created': bundle,
  'feedback.sent': target,
}
export const serviceMethods = {
  'memory.write': { params: memoryInput, result: memoryRecord },
  'memory.recall': { params: target, result: memoryRecord.nullable() },
  'memory.search': {
    params: obj({ query: text, limit: z.int().positive().max(100).optional() }),
    result: z.array(memoryRecord.extend({ score: z.number() })),
  },
  'memory.forget': { params: target, result: ok },
  'memory.undo': { params: target, result: memoryRecord.nullable() },
  'memory.history': { params: target, result: z.array(obj({ revision: id.nullable(), timestamp: text })) },
  'memory.rebuild': { params: empty, result: count },
  'memory.settings': { params: empty, result: serviceEvents['memory.embedding'] },
  'memory.configure': { params: obj({ embedding, revision: count.optional() }), result: ok },
  'context.configure': { params: context, result: ok },
  'context.status': { params: agent, result: context.extend({ tokens: count, due: z.boolean() }) },
  'context.compact': {
    params: agent.extend({ summary: text.optional(), switched: z.boolean().optional() }),
    result: compact,
  },
  'workspaces.list': { params: empty, result: z.array(workspace) },
  'workspaces.acquire': { params: agent.extend({ taskId: text }), result: workspace },
  'workspaces.release': { params: target, result: workspace },
  'workspaces.dependencies': { params: target, result: z.boolean() },
  'workspaces.merge': { params: target, result: z.boolean() },
  'checkpoints.list': { params: agent, result: z.array(checkpoint) },
  'checkpoints.write': { params: agent.extend({ path: text, content: z.string() }), result: checkpoint },
  'checkpoints.undo': { params: target.extend({ agentId: text.optional() }), result: ok },
  'mcp.connect': { params: connection.extend({ server }), result: connected },
  'mcp.list': { params: empty, result: z.array(connected) },
  'mcp.disconnect': { params: connection, result: ok },
  'mcp.call': {
    params: connection.extend({ tool: text, arguments: z.record(z.string(), z.json()) }),
    result: z.json(),
  },
  'mcp.import': {
    params: obj({ source: z.enum(['claude', 'codex']), agentId: text }),
    result: z.array(connection.extend({ server })),
  },
  'imports.active': { params: empty, result: z.array(progress) },
  'imports.cancel': { params: obj({ operation: id }), result: ok },
  'imports.preview': {
    params: importSource.extend({ offset: count.optional() }),
    result: report.extend({ items: z.array(importItem), totalItems: count, nextOffset: count.nullable() }),
  },
  'imports.run': {
    params: importSource.extend({ itemIds: z.array(itemId).optional(), kinds: z.array(importKind).optional() }),
    result: report,
  },
  'imports.generate': { params: agent.extend({ memories: z.array(id).min(1) }), result: z.array(text) },
  'telemetry.configure': { params: settings, result: ok },
  'telemetry.status': { params: empty, result: settings.extend({ counts: z.record(z.string(), count) }) },
  'feedback.create': {
    params: obj({
      description: text,
      screenshot: z.base64().max(8_000_000).optional(),
      logs: z.boolean().optional(),
      clientLogs: z.string().max(400_000).optional(),
    }),
    result: bundle,
  },
  'feedback.send': { params: target, result: ok },
}
export type MemoryRecord = z.infer<typeof memoryRecord>
export type Workspace = z.infer<typeof workspace>
export type Checkpoint = z.infer<typeof checkpoint>
export type ImportProgress = z.infer<typeof progress>
export type ImportItem = z.infer<typeof importItem>
export type ImportSource = z.infer<typeof source>
export type ServerConfig = z.infer<typeof server>
