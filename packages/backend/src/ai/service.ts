import { UserPreferences } from '../preferences.js'
import { Workspaces } from '../workspace/index.js'
import { Services } from '../services.js'
import { ProviderSetup } from '../providers/setup/service.js'
import { BaseCore } from '../core/index.js'
import { EncryptedVault, type Encryption } from '../core/vault.js'
import { CreditPolicy } from '../core/limit.js'
import { Inbox } from '../core/inbox.js'
import { PermissionEngine } from '../core/permissions.js'
import { sanitized, type EventBus } from '../events.js'
import type { ExtensionService } from '../extensions/service.js'
import type { Home } from '../home.js'
import type { Store } from '../store/index.js'
import { BinaryPins } from '../providers/setup/pins.js'
import { Providers } from '../providers/index.js'
import { BuiltinTools } from './tools.js'
import { Graph, modes } from './graph.js'
import { Ledger } from './ledger.js'
import { ModelLoop } from './loop.js'
import { notice, Rejected } from './errors.js'
import { Runtime } from './runtime.js'

export class AIService {
  readonly core: BaseCore
  readonly runtime: Runtime
  readonly setup: ProviderSetup
  readonly services: Services

  constructor(home: Home, store: Store, events: EventBus, extensions: ExtensionService, encryption?: Encryption) {
    const { methods, registry, plugins, history } = extensions
    const graph = new Graph(events)
    const preferences = new UserPreferences(events, methods, store.composer, graph)
    const limit = new CreditPolicy(events)
    const permissions = new PermissionEngine(graph, home, events)
    const inbox = new Inbox(events)
    plugins.approveProvider = (pkg, signal) =>
      inbox.ask(
        { agentId: 'main', action: 'execute', target: pkg.manifest.name },
        AbortSignal.any([signal, AbortSignal.timeout(120000)]),
        notice('approval.pluginProvider', { name: pkg.manifest.name }),
      )
    const vault = new EncryptedVault(store.credentials, encryption)
    this.core = new BaseCore(vault, history, permissions, inbox, limit)
    const workspaces = new Workspaces(home, this.core, events)
    const providers = new Providers(events, vault, workspaces, new BinaryPins(home, permissions.protectedPaths))
    this.setup = new ProviderSetup(home, providers, vault, events, methods, inbox)
    const ledger = new Ledger(events, limit, this.setup.catalog)
    this.services = new Services(home, events, graph, this.core, this.setup.catalog, extensions, workspaces, ledger)
    const runtime = new Runtime(
      graph,
      ledger,
      this.core,
      events,
      new ModelLoop(registry, ledger),
      this.services,
      preferences,
    )
    this.runtime = runtime
    plugins.registerBuiltin(providers)
    plugins.registerBuiltin(
      new BuiltinTools(home, this.core, this.services, (agentId, content) => {
        events.publish({ type: 'agent.suggestion', agentId, payload: { agentId, content } })
      }),
    )

    methods.register('sandbox.status', () => ({ available: workspaces.sandbox.available }))
    methods.register('providers.list', () =>
      providers.list(registry).map((provider) => {
        const ids = this.setup.catalog.ids(provider.id)
        return ids.length ? { ...provider, models: ids } : provider
      }),
    )
    methods.register('providers.configure', (config) => {
      providers.configure(config)
      this.setup.changed(config.id)
      return true
    })
    methods.register('providers.setKey', async ({ id, key }) => {
      await providers.key(id, key)
      this.setup.changed(id)
      return true as const
    })
    methods.register('providers.deleteKey', async ({ id }) => {
      await providers.key(id)
      this.setup.changed(id)
      return true as const
    })
    methods.register('agents.list', () => graph.list())
    methods.register('agents.create', (input) => graph.create(input))
    methods.register('agents.update', (input) => {
      if (
        !input.mode ||
        Object.keys(input).filter((key) => key !== 'revision').length > 2 ||
        modes.indexOf(input.mode) >= modes.indexOf(graph.get(input.agentId).mode)
      )
        runtime.idle(input.agentId)
      return graph.update(input)
    })
    methods.register('agents.connect', (edge) => {
      graph.link(edge, true)
      return true
    })
    methods.register('agents.disconnect', (edge) => {
      graph.link(edge, false)
      return true
    })
    const removable = (agentId: string) => {
      runtime.idle(agentId)
      if (
        inbox.pending().some((item) => item.agentId === agentId) ||
        workspaces.list().some((w) => w.agentId === agentId && w.state === 'active')
      )
        throw new Rejected('agent.busy')
    }
    methods.register('agents.deleteBranch', (input) => graph.deleteBranch(input, removable))
    methods.register('agents.delete', ({ agentId }) => {
      removable(agentId)
      graph.delete(agentId)
      return true
    })
    methods.register('agents.send', (input) => runtime.send(input))
    methods.register('agents.delegate', (input) => {
      const { agentId, taskId } = runtime.delegate(input)
      return { agentId, taskId }
    })
    methods.register('agents.askParent', ({ agentId, question }) => runtime.ask(agentId, question))
    methods.register('agents.consult', ({ from, to, question }) => runtime.ask(from, question, to))
    methods.register('agents.stop', ({ agentId }) => {
      runtime.stop(agentId)
      return true
    })
    methods.register('agents.stopAll', async () => {
      await runtime.stopAll()
      return true as const
    })
    methods.register('agents.context', ({ agentId }) => this.services.context.messages(agentId))
    methods.register('agents.history', ({ agentId, after }) =>
      Array.from(store.readAfter(after ?? 0))
        .filter((event) => event.agentId === agentId && event.type !== 'agent.delta')
        .map((event) => sanitized(event)),
    )
    methods.register('permissions.get', () => permissions.policy)
    methods.register('permissions.set', (policy) => {
      permissions.configure(policy)
      return true
    })
    methods.register('permissions.check', (request) => permissions.check(request))
    methods.register('permissions.mode', (input) => {
      if (modes.indexOf(input.mode) >= modes.indexOf(graph.get(input.agentId).mode)) runtime.idle(input.agentId)
      return graph.update(input)
    })
    methods.register('events.history', (input) => store.history(input))
    methods.register('workspace.snapshot', ({ limit }) => {
      const credits = ledger.status()
      return {
        ...graph.list(),
        history: store.history({ limit }),
        credits,
        sequence: store.state().sequence,
        preferences: preferences.current,
        approvals: inbox.pending(),
        approvalHistory: inbox.history().reverse(),
      }
    })
    methods.register('approvals.history', (input) => inbox.history(input))
    methods.register('approvals.list', () => inbox.pending())
    methods.register('approvals.resolve', ({ id, allowed }) => {
      inbox.resolve(id, allowed)
      return true
    })
    methods.register('credits.status', () => ledger.status())
    methods.register('credits.setLimit', ({ limit: choice, revision }) => {
      limit.configure({ ...limit.settings, limit: choice, revision })
      return ledger.status()
    })
    methods.register('credits.configure', (settings) => {
      limit.configure(settings)
      return true
    })
    methods.register('credits.grant', ({ taskId, credits }) => ledger.grant(taskId, credits))
    methods.register('credits.confirm', () => {
      limit.confirm()
      return true
    })
  }
}
