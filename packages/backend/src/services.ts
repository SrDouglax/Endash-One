import { Rejected } from './ai/errors.js'
import type { Ledger } from './ai/ledger.js'
import type { EventBus } from './events.js'
import type { Home } from './home.js'
import type { ExtensionService } from './extensions/service.js'
import type { Graph } from './ai/graph.js'
import type { Catalog } from './providers/setup/catalog.js'
import type { ProtectedCore } from './core/index.js'
import { ContextManager } from './ai/context.js'
import type { Workspaces } from './workspace/index.js'
import { Importers } from './imports/index.js'
import { Hub } from './mcp/hub.js'
import { MemoryEngine } from './memory/engine.js'
import { Feedback } from './feedback.js'

export class Services {
  readonly memory: MemoryEngine
  readonly context: ContextManager
  readonly workspaces: Workspaces
  readonly catalog: Catalog
  private readonly imports: Importers
  private readonly hub: Hub
  private readonly feedback: Feedback
  private readonly abort = new AbortController()

  constructor(
    home: Home,
    events: EventBus,
    graph: Graph,
    core: ProtectedCore,
    catalog: Catalog,
    { registry, methods, plugins }: ExtensionService,
    work: Workspaces,
    ledger: Ledger,
  ) {
    const memory = (this.memory = new MemoryEngine(home, events, registry, core.credentials, ledger))
    const context = (this.context = new ContextManager(graph, memory, events, catalog))
    this.workspaces = work
    this.catalog = catalog
    const imports = (this.imports = new Importers(graph, events, registry, memory, work, home))
    const hub = (this.hub = new Hub(graph, core, registry, events, work.sandbox))
    const feedback = (this.feedback = new Feedback(home, events))
    plugins.registerBuiltin(memory)
    plugins.registerBuiltin(imports)
    methods.register('memory.write', (params) => memory.write(params))
    methods.register('memory.search', ({ query, limit }) => memory.search(query, limit))
    methods.register('memory.recall', ({ id }) => memory.recall(id))
    methods.register('memory.forget', ({ id }) => {
      memory.forget(id)
      return true
    })
    methods.register('memory.history', ({ id }) => memory.archive.history(id))
    methods.register('memory.undo', ({ id }) => memory.undo(id))
    methods.register('memory.rebuild', () => {
      if (imports.jobs.running) throw new Rejected('import.busy')
      return memory.rebuild()
    })
    methods.register('memory.settings', () => memory.settings)
    methods.register('memory.configure', (params) => {
      memory.configure(params)
      return true
    })
    methods.register('context.configure', (params) => {
      context.configure(params)
      return true
    })
    methods.register('context.compact', (params) => context.compact(params))
    methods.register('context.status', ({ agentId }) => context.status(agentId))
    methods.register('workspaces.list', () => work.list())
    methods.register('workspaces.acquire', ({ agentId, taskId }) => work.acquire(graph.get(agentId), taskId))
    methods.register('workspaces.release', ({ id }) => work.release(id))
    methods.register('workspaces.dependencies', ({ id }) => work.dependencies(id, this.abort.signal))
    methods.register('workspaces.merge', ({ id }) => work.merge(id, this.abort.signal))
    methods.register('checkpoints.list', ({ agentId }) => work.checkpoints.list(agentId))
    methods.register('checkpoints.write', ({ agentId, path, content }) => work.write(graph.get(agentId), path, content))
    methods.register('checkpoints.undo', async ({ id, agentId }) => {
      await work.checkpoints.undo(id, agentId)
      return true as const
    })
    methods.register('mcp.connect', (params) => hub.connect(params))
    methods.register('mcp.disconnect', async (params) => {
      await hub.disconnect(params)
      return true as const
    })
    methods.register('mcp.list', () => hub.list())
    methods.register('mcp.call', (params) => hub.call(params))
    methods.register('mcp.import', (params) => imports.configurations(params))
    methods.register('imports.active', () => imports.jobs.active())
    methods.register('imports.cancel', ({ operation }) => {
      imports.jobs.cancel(operation)
      return true
    })
    methods.register('imports.preview', (params) => imports.preview(params))
    methods.register('imports.run', (params) => imports.run(params))
    methods.register('imports.generate', (params) => imports.generate(params))
    methods.register('telemetry.status', () => feedback.status())
    methods.register('telemetry.configure', (params) => {
      feedback.configure(params)
      return true
    })
    methods.register('feedback.create', (params) => feedback.create(params))
    methods.register('feedback.send', async ({ id }) => {
      await feedback.send(id)
      return true as const
    })
  }

  async close() {
    this.abort.abort()
    await this.imports.jobs.close()
    await this.hub.close()
    await this.workspaces.snapshots.clear()
    this.memory.close()
    this.feedback.close()
  }
}
