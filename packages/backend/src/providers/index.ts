import { Antigravity } from './antigravity.js'
import { mkdirSync, realpathSync } from 'node:fs'
import type { Home } from '../home.js'
import { attachmentTypes } from './attachments.js'
import { nextRevision } from '../revision.js'
import { ProviderGuarantees } from './guarantees.js'
import { BinaryPins } from './setup/pins.js'
import type { Workspaces } from '../workspace/index.js'
import { isAbsolute, relative, resolve } from 'node:path'
import { canonical } from '../core/permissions.js'
import { within } from '../ai/graph.js'
import { bridge } from '../mcp/bridge.js'
import { locate, isHarness } from './setup/harnesses.js'
import { defineManifest } from '@endash/plugin-sdk'
import type { ProviderConfig, Result } from '@endash/protocol'
import type { EventBus } from '../events.js'
import type { Extensions } from '../extensions/registry.js'
import type { TrustedPlugin } from '../plugins/trusted.js'
import type { CredentialVault } from '../core/vault.js'
import { notice, Rejected } from '../ai/errors.js'
import { executable, HarnessWorker } from './worker.js'
import { ApiProvider } from './api.js'
import { claude } from './claude.js'
import { codex } from './codex.js'
import { acp } from './acp.js'
import { AgentStyle } from './style.js'

const models = {
  openai: ['gpt-4.1-mini', 'gpt-5'],
  anthropic: ['claude-sonnet-4-5'],
  google: ['gemini-2.5-flash'],
  openrouter: [],
  compatible: [],
  opencode: [],
  antigravity: [],
  claude: ['sonnet'],
  codex: ['gpt-5.2-codex'],
  acp: [],
}
const owner = 'endash.providers'

export class Providers implements TrustedPlugin {
  private readonly configs = new Map<string, ProviderConfig>()
  readonly manifest = defineManifest({
    id: owner,
    name: 'providers.title',
    version: '1.0.0',
    engine: '^1',
    permissions: ['provider'],
    backend: 'index.js',
    contributions: Object.entries(models).map(([id, models]) => ({
      kind: 'provider',
      id,
      models,
      feature: id,
      description: 'providers.' + id,
    })),
  })

  constructor(
    private readonly events: EventBus,
    private readonly vault: CredentialVault,
    private readonly workspaces: Workspaces,
    readonly pins: BinaryPins,
    private readonly home: Home,
  ) {
    events.subscribe(0, (e) => {
      if (e.type === 'provider.configured') this.configs.set(e.payload.id, e.payload)
    })
  }

  worker(name: string, path: string, sandbox: string[]) {
    if (name !== 'antigravity') return new HarnessWorker(this.pins, name, path, sandbox)
    const profile = resolve(this.home.state, 'antigravity')
    mkdirSync(profile, { recursive: true, mode: 0o700 })
    if (realpathSync(profile) !== profile) throw new Rejected('providers.invalidConfig')
    return new HarnessWorker(this.pins, name, path, sandbox, profile)
  }

  config(id: string) {
    return this.configs.get(id)
  }

  binary(name: string, renew = false) {
    const custom = this.configs.get(owner + '.' + name)?.executable
    const path = name === 'acp' ? custom && executable(custom) : locate(name)
    return path && this.pins.verify(name, path, renew) ? path : undefined
  }

  activate(registry: Extensions) {
    for (const declaration of this.manifest.contributions) {
      if (declaration.kind !== 'provider') continue
      const name = declaration.id
      const id = owner + '.' + name
      registry.add('provider', {
        id,
        owner,
        declaration,
        invoke: async (input, _, ctx) => {
          if (!ctx) throw new Rejected('agent.contextRequired')
          if (name === 'acp' || isHarness(name)) {
            const path = this.binary(name)
            if (!path) throw new Rejected('providers.notInstalled', { provider: name })
            const lines = input.messages.map((m) => JSON.stringify(m))
            const prompt = (name === 'codex' ? lines : [AgentStyle.message(ctx.agent, ctx.readOnly), ...lines]).join('\n')
            const nativeCodexWrites =
              name === 'codex' && !ctx.readOnly && !ctx.mediatedBudget && this.workspaces.nativeCodexWrites(ctx.agent)
            const run = async (folder: string) => {
              const sandbox = await this.workspaces.sandbox.command(ctx.agent, folder, {
                worker: path,
                harness: true,
                network: true,
                readOnly:
                  ctx.readOnly ||
                  (name === 'codex' && !nativeCodexWrites) ||
                  (name !== 'claude' && ['read', 'ask'].includes(ctx.agent.mode)),
              })
              ctx.signal.throwIfAborted()
              const worker = this.worker(name, path, sandbox)
              const scoped = {
                ...ctx,
                agent: { ...ctx.agent, folder },
                authorize: ((action, target, scope) => {
                  if (action === 'read' || action === 'write') {
                    if (resolve(folder, target).split('/').includes('.git')) return Promise.resolve(false)
                    const path = canonical(resolve(folder, target))
                    if (!within(folder, path)) return Promise.resolve(false)
                    target = resolve(ctx.agent.folder, relative(folder, path))
                  }
                  return ctx.authorize(action, target, scope)
                }) as typeof ctx.authorize,
              }
              if (name === 'opencode') return acp(scoped, prompt, worker, ['acp'])
              if (name === 'antigravity') {
                const connection = await bridge(scoped, registry)
                try {
                  return await new Antigravity(worker).run(scoped, prompt, connection)
                } finally {
                  connection.close()
                }
              }
              if (name === 'acp') return acp(scoped, prompt, worker, this.configs.get(id)?.args)
              const mediated = name === 'codex' && !nativeCodexWrites
              const connection = await bridge(mediated ? ctx : scoped, registry, mediated)
              try {
                if (name === 'claude')
                  return await claude(scoped, prompt, worker, connection, () =>
                    this.workspaces.beginWrite(ctx.agent, ctx.taskId, folder),
                  )
                return await codex(scoped, prompt, worker, connection, nativeCodexWrites)
              } finally {
                connection.close()
              }
            }
            if (ctx.readOnly) return run(ctx.agent.folder)
            if (name === 'claude' || (name === 'codex' && !nativeCodexWrites)) {
              return run(this.workspaces.map(ctx.agent, ctx.taskId, ctx.agent.folder, true))
            }
            return this.workspaces.external(ctx.agent, ctx.taskId, ctx.agent.folder, run)
          }
          const key = await this.vault.get(id)
          if (!key) throw new Rejected('providers.missingKey', { provider: name })
          return new ApiProvider(name).run(ctx, key, this.configs.get(id)?.baseURL)
        },
      })
    }
  }

  list(registry: Extensions): Result<'providers.list'> {
    return registry.list('provider').map((entry) => {
      const { id, declaration } = entry
      const name = declaration.id
      const harness = entry.owner === owner && (name === 'acp' || isHarness(name))
      const limitations = harness ? ['externalTools', 'externalContext', 'reportedUsage'] : []
      if (harness && name === 'codex') limitations.push('restrictedTools')
      if (harness && name === 'claude') limitations.push('restrictedTools')
      if (harness && name === 'antigravity') limitations.push('externalPermissions', 'noConsultation')
      if (harness && ['opencode', 'acp'].includes(name))
        limitations.push('externalPermissions', 'noConsultation', 'noDelegation')
      return {
        id,
        revision: 0,
        ...this.configs.get(id),
        models: declaration.models,
        kind: harness ? 'harness' : entry.owner === owner ? 'api' : 'plugin',
        capabilities: { login: harness && isHarness(name) },
        detected: !harness || !!this.binary(name),
        hasKey: this.vault.has(id),
        enforceableModes: ProviderGuarantees.modes(id),
        attachmentTypes: attachmentTypes(entry),
        limitations: limitations.map((key) => notice('providers.' + key)),
      }
    })
  }

  configure(config: ProviderConfig) {
    const { id, executable: program, baseURL } = config
    const revision = nextRevision(this.configs.get(id)?.revision, config.revision)
    if (id === owner + '.acp') {
      if (!program || !isAbsolute(program) || !executable(program) || baseURL)
        throw new Rejected('providers.invalidExecutable')
    } else if (id !== owner + '.compatible' || !baseURL || program || config.args)
      throw new Rejected('providers.invalidConfig')
    if (baseURL !== this.configs.get(id)?.baseURL && this.vault.has(id)) {
      throw new Rejected('providers.removeKeyFirst')
    }
    if (program && !this.pins.verify('acp', program, true)) throw new Rejected('providers.invalidExecutable')
    this.events.publish({ type: 'provider.configured', payload: { ...config, revision } })
  }

  async key(id: string, key?: string) {
    const name = id.slice(owner.length + 1)
    if (!id.startsWith(owner + '.') || !Object.hasOwn(models, name) || name === 'acp' || isHarness(name)) {
      throw new Rejected('providers.invalidKeyTarget')
    }
    if (key) await this.vault.set(id, key)
    else this.vault.delete(id)
    this.events.publish({ type: 'provider.keyChanged', payload: { id, hasKey: !!key } })
  }
}
