import { mkdtempSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gt, valid } from 'semver'
import type { CatalogModel, ProviderHealth } from '@endash/protocol'
import { Rejected } from '../../ai/errors.js'
import type { Inbox } from '../../core/inbox.js'
import type { CredentialVault } from '../../core/vault.js'
import type { EventBus } from '../../events.js'
import type { Home } from '../../home.js'
import type { MethodRegistry } from '../../protocol/registry.js'
import type { Providers } from '../index.js'
import { SetupActions } from './actions.js'
import { ModelAPI } from './api.js'
import { Catalog } from './catalog.js'
import { harnesses, isHarness, prefix, type Harness } from './harnesses.js'
import type { UsagePolicy } from '../../core/limit.js'
import { Probe } from './probe.js'

const names = ['openrouter','openai','anthropic','google','compatible',...Object.keys(harnesses),'acp']

export class ProviderSetup {
  readonly catalog: Catalog
  private readonly cwd: string
  private readonly actions: SetupActions
  private readonly api = new ModelAPI()
  private readonly probe: Probe
  private readonly health = new Map<string, ProviderHealth>()
  private readonly active = new Map<string,Promise<ProviderHealth>>()
  private readonly controller = new AbortController()
  private readonly timer: NodeJS.Timeout
  private readonly initial: NodeJS.Timeout
  private batch?: Promise<ProviderHealth[]>
  private readonly revisions = new Map<string, number>()

  constructor(home: Home, private readonly providers: Providers, private readonly vault: CredentialVault,
    private readonly events: EventBus, methods: MethodRegistry, inbox: Inbox, limit: UsagePolicy) {
    const cwd = mkdtempSync(join(tmpdir(),'endash-providers-'))
    this.cwd = cwd
    this.catalog = new Catalog(home)
    this.probe = new Probe(cwd, this.controller.signal, providers, (provider, windows) => limit.observe(provider, windows))
    this.actions = new SetupActions(inbox,events,cwd,providers,async id => {
      this.providers.binary(id.slice(prefix.length),true)
      await this.active.get(id)
      return this.refresh(id)
    })
    events.subscribe(0,e => {
      if (e.type === 'provider.health') this.health.set(e.payload.id,e.payload)
    })
    methods.register('providers.detect', ({ id }) => {
      for (const key of this.ids(id)) this.providers.binary(key.slice(prefix.length),true)
      return this.refreshAll(id)
    })
    methods.register('providers.health', ({ id }) => this.ids(id).map(key => this.health.get(key) ?? this.pending(key)))
    methods.register('models.refresh', ({ id }) => this.refreshAll(id))
    methods.register('models.search', input => this.catalog.search(input))
    for (const action of ['install','update','login'] as const) {
      methods.register(`providers.${action}`, ({ id }) => this.actions.start(id,action))
    }
    methods.register('providers.cancel', ({ operation }) => {
      this.actions.cancel(operation)
      return true
    })
    const scheduled = () => { if (!process.env.ENDASH_OFFLINE) void this.refreshAll().catch(() => {}) }
    this.initial = setTimeout(scheduled,1500).unref()
    this.timer = setInterval(scheduled,6 * 3600 * 1000).unref()
  }

  private ids(id?: string) {
    if (!id) return names.map(name => prefix + name)
    if (!id.startsWith(prefix) || !names.includes(id.slice(prefix.length))) throw new Rejected('providers.unknown')
    return [id]
  }

  private pending(id: string): ProviderHealth {
    const name = id.slice(prefix.length)
    const harness = isHarness(name) || name === 'acp'
    const executable = harness ? this.providers.binary(name) || null : null
    return {
      id, executable, loggedIn:null, version:null, latest:null, checkedAt:new Date().toISOString(),
      status: harness ? executable ? 'unreachable' : 'notInstalled' : this.vault.has(id) ? 'unreachable' : 'needsLogin',
    }
  }

  changed(id: string) {
    this.revisions.set(id,(this.revisions.get(id) ?? 0) + 1)
    if (id !== prefix + 'openrouter') this.catalog.clear(id)
    this.health.delete(id)
    void Promise.resolve(this.active.get(id)).then(() => this.refresh(id)).catch(() => {})
  }

  private refreshAll(id?: string) {
    if (id) return this.scan(id)
    clearTimeout(this.initial)
    return this.batch ??= this.scan().finally(() => { this.batch = undefined })
  }

  private async scan(id?: string) {
    const result = []
    for (const key of this.ids(id)) {
      if (this.controller.signal.aborted) break
      result.push(await this.refresh(key))
    }
    return result
  }

  private refresh(id: string) {
    const current = this.active.get(id)
    if (current) return current
    const task = this.discover(id).finally(() => this.active.delete(id))
    this.active.set(id,task)
    return task
  }

  private async latest(name: Harness): Promise<string | null> {
    try {
      const platform = process.arch === 'x64' ? 'amd64' : process.arch === 'arm64' ? 'arm64' : null
      if (name === 'antigravity' && !platform) return null
      const url = name === 'antigravity'
        ? 'https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/linux_' + platform + '.json'
        : 'https://registry.npmjs.org/' + harnesses[name].package + '/latest'
      const response = await fetch(url,
        { signal:AbortSignal.any([this.controller.signal,AbortSignal.timeout(5000)]) })
      const data = await response.json() as { version?: string }
      return valid(data.version)
    } catch {
      return null
    }
  }

  private async harness(result: ProviderHealth, name: Harness | 'acp', path: string) {
    const { id } = result
    if (name === 'acp') {
      const args = this.providers.config(id)?.args ?? []
      const info = await this.probe.acp(id,path,args)
      result.version ??= info.version ?? null
      result.loggedIn = info.loggedIn
      return info.models
    }
    result.version = await this.probe.version(path, name)
    if (name === 'antigravity') {
      const info = await this.probe.antigravity(id, path)
      result.loggedIn = info.loggedIn
      return info.models
    }
    result.loggedIn = await this.probe.status(name,path)
    return this.probe[name](id,path)
  }

  private async discover(id: string) {
    const revision = this.revisions.get(id)
    const name = id.slice(prefix.length)
    const result = this.pending(id)
    const latest = isHarness(name) ? this.latest(name) : null
    let models: CatalogModel[] = []
    let failed = false
    try {
      if (isHarness(name) || name === 'acp') {
        if (result.executable) {
          models = await this.harness(result,name,result.executable)
          result.status = result.loggedIn ? 'ready' : 'needsLogin'
        }
      } else {
        const key = name === 'openrouter' ? undefined : await this.vault.get(id)
        if (this.controller.signal.aborted || revision !== this.revisions.get(id)) return result
        const base = this.providers.config(id)?.baseURL
        if (name === 'compatible' && !base && key) result.status = 'unreachable'
        if ((key || name === 'openrouter') && (name !== 'compatible' || base)) {
          models = await this.api.list(id,key,base)
          result.loggedIn = name === 'openrouter' ? null : true
          result.status = this.vault.has(id) ? 'ready' : 'needsLogin'
        }
      }
    } catch (error) {
      failed = true
      const missing = result.loggedIn === false || error instanceof Error && error.message === 'providers.needsLogin'
      if (missing) result.loggedIn = false
      result.status = error instanceof Error && error.message === 'providers.needsUpdate'
        ? 'needsUpdate' : missing ? 'needsLogin' : 'unreachable'
    }
    result.latest = await latest
    result.checkedAt = new Date().toISOString()
    if (this.controller.signal.aborted || revision !== this.revisions.get(id)) return result
    if (result.version && result.latest && gt(result.latest,result.version) && result.status === 'ready') {
      result.status = 'needsUpdate'
    }
    if (models.length) {
      const payload = this.catalog.replace(id,models)
      this.events.publish({ type:'models.refreshed',payload })
    } else if (failed) this.events.publish({ type:'models.refreshFailed',payload:{ id } })
    this.health.set(id,result)
    this.events.publish({ type:'provider.health',payload:result })
    return result
  }

  close() {
    clearInterval(this.timer)
    clearTimeout(this.initial)
    this.actions.close()
    this.controller.abort()
    this.catalog.close()
    try { rmdirSync(this.cwd) } catch {}
  }
}
