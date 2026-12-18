import { Rejected } from '../ai/errors.js'
import type { TrustedPlugin } from './trusted.js'
import { basename, join } from 'node:path'
import { renameSync, mkdtempSync, existsSync, writeFileSync } from 'node:fs'
import { watch, type FSWatcher } from 'chokidar'
import { satisfies } from 'semver'
import type { Lifecycle, PluginInfo } from '@endash/protocol'
import type { ChangeHistory } from '../core/history.js'
import type { EventBus } from '../events.js'
import type { Assets } from '../extensions/assets.js'
import type { Preferences } from '../extensions/preferences.js'
import type { Extensions } from '../extensions/registry.js'
import type { Home } from '../home.js'
import type { Logger } from '../logging.js'
import type { Effect } from './channel.js'
import { Contributions } from './contributions.js'
import type { Catalog, Package } from './files.js'
import { HostProcess, type PluginProcess } from './process.js'
import type { PluginStorage } from './storage.js'

interface Active {
  pkg: Package
  host?: PluginProcess
  since: number
}

export interface PluginManager {
  list(): PluginInfo[]
  refresh(): Promise<void>
  install(path: string): Promise<PluginInfo>
  enable(id: string, enabled: boolean): Promise<PluginInfo>
  reload(id: string): Promise<PluginInfo>
  uninstall(id: string): Promise<void>
  close(): Promise<void>
}

export class Manager implements PluginManager {
  private readonly abort = new AbortController()
  private authorized(pkg: Package) {
    return !pkg.manifest.permissions.includes('provider') || existsSync(join(this.home.state, 'provider-' + pkg.hash))
  }
  approveProvider?: (pkg: Package, signal: AbortSignal) => Promise<boolean>

  private async consent(pkg: Package) {
    if (this.authorized(pkg)) return
    if (!(await this.approveProvider?.(pkg, this.abort.signal))) throw new Rejected('permissions.denied')
    writeFileSync(join(this.home.state, 'provider-' + pkg.hash), '', { mode: 0o600 })
  }

  private readonly trusted = new Map<string, TrustedPlugin>()
  private readonly running = new Map<string, Active>()
  private readonly records = new Map<string, PluginInfo>()
  private readonly retries = new Map<string, NodeJS.Timeout>()
  private readonly failures = new Map<string, number>()
  private readonly contributions: Contributions
  private watcher?: FSWatcher
  private debounce?: NodeJS.Timeout
  private queue = Promise.resolve()
  private closing = false

  constructor(
    private readonly catalog: Catalog,
    private readonly registry: Extensions,
    private readonly preferences: Preferences,
    private readonly events: EventBus,
    private readonly history: ChangeHistory,
    private readonly storage: PluginStorage,
    private readonly assets: Assets,
    private readonly home: Home,
    private readonly log: Logger,
  ) {
    this.contributions = new Contributions(registry, events, storage, log)
  }

  registerBuiltin(plugin: TrustedPlugin) {
    const { id } = plugin.manifest
    if (!id.startsWith('endash.') || this.trusted.has(id)) throw new Error('plugins.invalidBuiltin')
    this.trusted.set(id, plugin)
  }

  async start() {
    this.watcher = watch(
      [this.catalog.builtin, ...['plugins', 'themes', 'skills'].map((dir) => join(this.home.app, dir))],
      { ignoreInitial: true, followSymlinks: false },
    )
    this.watcher.on('all', () => {
      clearTimeout(this.debounce)
      this.debounce = setTimeout(() => {
        void this.refresh().catch(() => this.log.error('Cannot refresh extensions'))
      }, 180)
    })
    this.watcher.on('error', () => this.log.error('Cannot watch user layer'))
    await this.refresh()
  }

  list() {
    return [...this.records.values()]
  }

  private info(id: string) {
    const info = this.records.get(id)
    if (!info) throw new Rejected('plugins.unknown')
    return info
  }

  private serial<T>(task: () => Promise<T>) {
    if (this.closing) return Promise.reject<T>(new Rejected('plugins.shuttingDown'))
    const result = this.queue.then(task)
    this.queue = result.then(
      () => {},
      () => {},
    )
    return result
  }

  private announce(id: string, action: Lifecycle['action'], extra: Partial<Lifecycle> = {}) {
    this.events.publish({ type: 'plugin.lifecycle', payload: { ...extra, action, id } })
  }

  private cancel(id: string) {
    clearTimeout(this.retries.get(id))
    this.retries.delete(id)
    this.failures.delete(id)
  }

  private async stop(id: string) {
    const active = this.running.get(id)
    if (!active) return
    this.running.delete(id)
    this.registry.remove(id)
    await active.host?.stop()
    this.announce(id, 'stopped')
  }

  private retry(id: string) {
    if (this.closing) return
    const count = this.failures.get(id) ?? 0
    const delay = Math.min(30000, 300 * 2 ** count)
    this.failures.set(id, count + 1)
    this.announce(id, 'restarting', { delay })
    this.retries.set(
      id,
      setTimeout(() => {
        this.retries.delete(id)
        void this.refresh().catch(() => this.log.error('Cannot restart plugin'))
      }, delay),
    )
  }

  private crashed(id: string, host: PluginProcess) {
    if (this.closing) return
    void this.serial(async () => {
      const active = this.running.get(id)
      if (active?.host !== host) return
      this.running.delete(id)
      this.registry.remove(id)
      this.announce(id, 'crashed', { pid: host.pid })
      if (Date.now() - active.since > 30000) this.failures.delete(id)
      this.retry(id)
      await this.sync()
    }).catch(() => this.log.error('Cannot recover plugin'))
  }

  private async launch(pkg: Package, info: PluginInfo) {
    const { id, migrations, permissions } = pkg.manifest
    this.announce(id, 'starting')
    info.status = 'starting'
    const builtin = this.trusted.get(id)
    if (builtin) {
      builtin.activate(this.registry)
      this.running.set(id, { pkg, since: Date.now() })
      this.announce(id, 'started', { pid: process.pid })
      return
    }
    if (!this.authorized(pkg)) {
      info.status = 'blocked'
      info.reason = 'plugins.providerApproval'
      return
    }
    let startup: Effect[] | undefined = []
    const host: PluginProcess = new HostProcess(
      (effect) => {
        if (!startup) return this.contributions.effect(pkg, effect)
        if (startup.length >= 128) throw new Rejected('plugins.startupLimit')
        startup.push(effect)
      },
      () => this.crashed(id, host),
    )
    try {
      this.storage.migrate(id, migrations)
      await host.start(pkg, permissions.includes('storage') ? this.storage.read(id) : {})
      this.contributions.register(pkg, host)
      for (const effect of startup) this.contributions.effect(pkg, effect)
      startup = undefined
      this.running.set(id, { pkg, host, since: Date.now() })
      this.announce(id, 'started', { pid: host.pid })
    } catch {
      this.registry.remove(id)
      await host.stop()
      this.announce(id, 'failed')
      info.status = 'failed'
      info.reason = 'plugins.activationFailed'
      this.retry(id)
    }
  }

  private async sync(force?: string) {
    const packages = this.catalog.scan()
    for (const [id, { manifest }] of this.trusted) {
      packages.set(id, { builtin: true, root: '', hash: manifest.version, manifest })
    }
    const order = new Set<string>()
    const visit = (id: string, stack = new Set<string>()): boolean => {
      if (order.has(id)) return true
      const pkg = packages.get(id)
      if (!pkg || stack.has(id) || !this.preferences.plugin(id) || this.retries.has(id)) return false
      stack.add(id)
      for (const [dep, range] of Object.entries(pkg.manifest.dependencies)) {
        const dependency = packages.get(dep)
        if (!dependency || !satisfies(dependency.manifest.version, range) || !visit(dep, stack)) return false
      }
      order.add(id)
      return true
    }
    for (const [id, old] of this.records) {
      const pkg = packages.get(id)
      if (!pkg || !this.preferences.plugin(id) || force === id || old.manifest.version !== pkg.manifest.version) {
        this.cancel(id)
      }
      if (!pkg) {
        this.records.delete(id)
        this.announce(id, 'removed')
      }
    }
    for (const id of packages.keys()) visit(id)
    const reload = new Set<string>()
    for (const id of order) {
      const pkg = packages.get(id)!
      const previous = this.running.get(id)?.pkg
      if (
        previous &&
        (id === force ||
          previous.hash !== pkg.hash ||
          previous.root !== pkg.root ||
          Object.keys(pkg.manifest.dependencies).some((dep) => reload.has(dep)))
      )
        reload.add(id)
    }
    for (const id of [...this.running.keys()].reverse()) {
      if (!order.has(id) || reload.has(id)) await this.stop(id)
    }
    for (const [id, { manifest, builtin }] of packages) {
      const old = this.records.get(id)
      if (!old) this.announce(id, 'discovered')
      const enabled = this.preferences.plugin(id)
      const info: PluginInfo = {
        manifest,
        builtin,
        execution: this.trusted.has(id) ? 'trusted' : 'sandbox',
        enabled,
        status: enabled ? 'blocked' : 'disabled',
      }
      if (this.retries.has(id)) info.status = 'restarting'
      else if (enabled && !order.has(id)) {
        info.reason = 'plugins.dependencyBlocked'
        if (old?.status !== 'blocked') this.announce(id, 'blocked')
      }
      this.records.set(id, info)
    }
    for (const id of order) {
      const info = this.info(id)
      if (Object.keys(info.manifest.dependencies).some((dep) => !this.running.has(dep))) {
        info.reason = 'plugins.dependencyFailed'
        this.announce(id, 'blocked')
        continue
      }
      if (!this.running.has(id)) await this.launch(packages.get(id)!, info)
      const active = this.running.get(id)
      if (active) {
        info.status = 'running'
        info.pid = active.host?.pid ?? process.pid
        if (reload.has(id)) this.announce(id, 'reloaded', { pid: info.pid })
      }
    }
    this.assets.refresh()
  }

  refresh() {
    return this.serial(() => this.sync())
  }

  reload(id: string) {
    return this.serial(async () => {
      const pkg = this.catalog.scan().get(id)
      if (pkg) await this.consent(pkg)
      await this.sync(id)
      return this.info(id)
    })
  }

  enable(id: string, enabled: boolean) {
    return this.serial(async () => {
      const pkg = this.catalog.scan().get(id)
      if (enabled && pkg) await this.consent(pkg)
      if (this.info(id).enabled !== enabled) this.announce(id, enabled ? 'enabled' : 'disabled')
      await this.sync()
      return this.info(id)
    })
  }

  install(path: string) {
    return this.serial(async () => {
      await this.consent(this.catalog.load(path, false))
      const id = this.catalog.install(path)
      this.history.commit('Install ' + id, 'plugins/' + id)
      this.announce(id, 'installed')
      await this.sync()
      return this.info(id)
    })
  }

  uninstall(id: string) {
    return this.serial(async () => {
      const pkg = this.catalog.scan().get(id)
      if (!pkg || pkg.builtin) throw new Rejected('plugins.notUserPlugin')
      const path = 'plugins/' + basename(pkg.root)
      this.history.snapshot(path)
      const archive = mkdtempSync(join(this.home.checkpoints, 'uninstall-'))
      const checkpoint = join(archive, id)
      renameSync(pkg.root, checkpoint)
      try {
        this.history.commit('Uninstall ' + id, path)
      } catch (error) {
        renameSync(checkpoint, pkg.root)
        throw error
      }
      this.announce(id, 'uninstalled')
      await this.sync()
    })
  }

  rollback(revision: string) {
    return this.serial(async () => {
      const change = this.history.rollback(revision)
      for (const id of [...this.running.keys()].reverse()) await this.stop(id)
      await this.sync()
      return change
    })
  }

  async close() {
    this.closing = true
    this.abort.abort()
    await this.watcher?.close()
    clearTimeout(this.debounce)
    await this.queue
    for (const id of this.retries.keys()) this.cancel(id)
    for (const id of [...this.running.keys()].reverse()) await this.stop(id)
  }
}
