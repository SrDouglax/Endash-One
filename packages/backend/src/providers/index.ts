import type { Workspaces } from '../workspace/index.js'
import { isAbsolute, relative, resolve } from 'node:path'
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
import { executable } from './worker.js'
import { ApiProvider } from './api.js'
import { claude } from './claude.js'
import { codex } from './codex.js'
import { acp } from './acp.js'

const adapters = { claude, codex, acp }
const models = {
  openai: ['gpt-4.1-mini','gpt-5'], anthropic: ['claude-sonnet-4-5'], google: ['gemini-2.5-flash'],
  openrouter: [], compatible: [], opencode: [], gemini: [], claude: ['sonnet'], codex: ['gpt-5.2-codex'], acp: [],
}
const owner = 'endash.providers'

export class Providers implements TrustedPlugin {
  private readonly configs = new Map<string, ProviderConfig>()
  readonly manifest = defineManifest({
    id: owner, name: 'providers.title', version: '1.0.0', engine: '^1', permissions: [],
    backend: 'index.js', contributions: Object.entries(models).map(([id, models]) => ({
      kind: 'provider', id, models, feature: id, description: 'providers.' + id,
    })),
  })

  constructor(private readonly events: EventBus, private readonly vault: CredentialVault,
    private readonly workspaces: Workspaces) {
    events.subscribe(0, e => {
      if (e.type === 'provider.configured') this.configs.set(e.payload.id, e.payload)
    })
  }

  config(id: string) {
    return this.configs.get(id)
  }

  binary(name: string) {
    const custom = this.configs.get(owner + '.' + name)?.executable
    return name === 'acp' ? custom && executable(custom) : locate(name)
  }

  activate(registry: Extensions) {
    for (const declaration of this.manifest.contributions) {
      if (declaration.kind !== 'provider') continue
      const name = declaration.id
      const id = owner + '.' + name
      registry.add('provider', { id, owner, declaration, invoke: async (input, _, ctx) => {
        if (!ctx) throw new Rejected('agent.contextRequired')
        if (name === 'acp' || isHarness(name)) {
          const path = this.binary(name)
          if (!path) throw new Rejected('providers.notInstalled', { provider: name })
          const prompt = input.messages.map(m => JSON.stringify(m)).join('\n')
          const run = async (folder:string) => {
            const scoped = { ...ctx,agent:{ ...ctx.agent,folder },authorize: ((action,target,scope) => {
              if (action === 'read' || action === 'write') {
                const path = resolve(folder,target)
                if (within(folder,path)) target = resolve(ctx.agent.folder,relative(folder,path))
              }
              return ctx.authorize(action,target,scope)
            }) as typeof ctx.authorize }
            if (name === 'opencode') return acp(scoped,prompt,path,['acp'])
            if (name === 'gemini') return acp(scoped,prompt,path,['--acp'])
            if (name === 'acp') return acp(scoped,prompt,path,this.configs.get(id)?.args)
            const connection = await bridge(scoped,registry)
            try {
              return await adapters[name](scoped,prompt,path,connection)
            } finally {
              connection.close()
            }
          }
          if (ctx.readOnly || name === 'codex') return run(ctx.agent.folder)
          return this.workspaces.external(ctx.agent,ctx.taskId,ctx.agent.folder,run)
        }
        const key = await this.vault.get(id)
        if (!key) throw new Rejected('providers.missingKey', { provider: name })
        return new ApiProvider(name).run(ctx, key, this.configs.get(id)?.baseURL)
      } })
    }
  }

  list(registry: Extensions): Result<'providers.list'> {
    return registry.list('provider').map(entry => {
      const { id, declaration } = entry
      const name = declaration.id
      const harness = entry.owner === owner && (name === 'acp' || isHarness(name))
      const limitations = harness ? ['externalTools','externalContext','reportedUsage'] : []
      if (harness && name === 'codex') limitations.push('readOnlySandbox', 'noConsultation')
      if (harness && name === 'claude') limitations.push('restrictedTools')
      if (harness && ['opencode','gemini','acp'].includes(name)) limitations.push('externalPermissions', 'noConsultation','noDelegation')
      return {
        id, ...this.configs.get(id), models: declaration.models,
        kind: harness ? 'harness' : entry.owner === owner ? 'api' : 'plugin',
        detected: !harness || !!this.binary(name), hasKey: this.vault.has(id),
        limitations: limitations.map(key => notice('providers.' + key)),
      }
    })
  }

  configure(config: ProviderConfig) {
    const { id, executable: program, baseURL } = config
    if (id === owner + '.acp') {
      if (!program || !isAbsolute(program) || !executable(program) || baseURL) throw new Rejected('providers.invalidExecutable')
    } else if (id !== owner + '.compatible' || !baseURL || program || config.args) throw new Rejected('providers.invalidConfig')
    if (baseURL !== this.configs.get(id)?.baseURL && this.vault.has(id)) {
      throw new Rejected('providers.removeKeyFirst')
    }
    this.events.publish({ type: 'provider.configured', payload: config })
  }

  async key(id: string, key?: string) {
    const name = id.slice(owner.length + 1)
    if (!id.startsWith(owner + '.') || !Object.hasOwn(models, name) || (name === 'acp' || isHarness(name))) {
      throw new Rejected('providers.invalidKeyTarget')
    }
    if (key) await this.vault.set(id, key)
    else this.vault.delete(id)
    this.events.publish({ type: 'provider.keyChanged', payload: { id, hasKey: !!key } })
  }
}
