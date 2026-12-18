import { Rejected } from '../ai/errors.js'
import { eventTypes } from '@endash/protocol'
import { GitHistory } from '../core/history.js'
import type { EventBus } from '../events.js'
import type { Home } from '../home.js'
import type { Logger } from '../logging.js'
import { Catalog } from '../plugins/files.js'
import { Manager } from '../plugins/manager.js'
import { PluginDatabase } from '../plugins/storage.js'
import { Registry } from '../protocol/registry.js'
import { Assets } from './assets.js'
import { Preferences } from './preferences.js'
import { ExtensionRegistry } from './registry.js'

export class ExtensionService {
  readonly history: GitHistory
  readonly registry: ExtensionRegistry
  readonly methods: Registry
  readonly plugins: Manager
  readonly assets: Assets
  private readonly storage: PluginDatabase
  private readonly preferences: Preferences

  constructor(home: Home, private readonly events: EventBus, log: Logger) {
    this.preferences = new Preferences(events)
    this.registry = new ExtensionRegistry(id => this.preferences.feature(id))
    this.methods = new Registry(this.registry,log)
    this.assets = new Assets(home, this.registry, events, log)
    this.storage = new PluginDatabase(home)
    const catalog = new Catalog(home, log)
    this.history = new GitHistory(home, events, finish => {
      this.storage.reconcile([...catalog.scan().values()].map(pkg => pkg.manifest), finish)
    })
    this.plugins = new Manager(catalog, this.registry, this.preferences, events, this.history,
      this.storage, this.assets, home, log)
    for (const [id, schema] of Object.entries(eventTypes)) {
      this.registry.add('event', { id, owner: 'core', declaration: { kind: 'event', id, payload: {} }, schema })
    }
    this.register()
  }

  private register() {
    const { methods, plugins, registry, assets, history } = this
    methods.register('plugins.list', () => plugins.list())
    methods.register('plugins.install', ({ path }) => plugins.install(path))
    methods.register('plugins.enable', ({ id }) => plugins.enable(id, true))
    methods.register('plugins.disable', ({ id }) => plugins.enable(id, false))
    methods.register('plugins.reload', ({ id }) => plugins.reload(id))
    methods.register('plugins.uninstall', async ({ id }) => {
      await plugins.uninstall(id)
      return true as const
    })
    methods.register('plugins.refresh', async () => {
      await plugins.refresh()
      return true as const
    })
    methods.register('extensions.call', ({ id, input }) => {
      const entry = registry.get('method', id)
      if (!entry || entry.owner === 'core') throw new Rejected('plugins.unknownMethod')
      return entry.invoke(input)
    })
    methods.register('features.list', () => registry.features())
    methods.register('features.set', feature => {
      if (!registry.features().some(f => f.id === feature.id)) throw new Rejected('plugins.unknownFeature')
      this.events.publish({ type: 'feature.changed', payload: feature })
      assets.changed()
      return feature
    })
    methods.register('themes.list', () => {
      const selected = this.preferences.selected
      return { selected: selected && registry.get('theme', selected) ? selected : null, themes: assets.themes() }
    })
    methods.register('themes.select', selection => {
      if (selection.id && !registry.get('theme', selection.id)) throw new Rejected('plugins.unknownTheme')
      this.events.publish({ type: 'theme.selected', payload: selection })
      return selection
    })
    methods.register('skills.list', () => assets.list())
    methods.register('skills.get', ({ id }) => assets.get(id))
    methods.register('skills.refresh', () => { assets.refresh(); return true })
    methods.register('skills.set', ({ id, enabled }) => { assets.enable(id, enabled); return true })
    methods.register('skills.remove', ({ id }) => { assets.remove(id); return true })
    methods.register('themes.refresh', () => { assets.refresh(); return true })
    methods.register('history.list', () => history.list())
    methods.register('history.commit', ({ description }) => history.commit(description))
    methods.register('history.rollback', ({ revision }) => plugins.rollback(revision))
  }

  async close() {
    await this.plugins.close()
    this.preferences.close()
    this.storage.close()
  }
}
