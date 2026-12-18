import { z } from 'zod'
import {
  operations, themeSchema, type Declaration, type Input, type Operation, type Output,
} from '@endash/plugin-sdk'
import type { EventBus } from '../events.js'
import { loadSkill } from '../extensions/assets.js'
import type { Extensions } from '../extensions/registry.js'
import type { Logger } from '../logging.js'
import type { Effect } from './channel.js'
import { readAsset, type Package } from './files.js'
import type { PluginProcess } from './process.js'
import type { PluginStorage } from './storage.js'

function record(fields: Declaration<'event'>['payload']) {
  const types = { string: z.string(), number: z.number(), boolean: z.boolean(), json: z.json() }
  return z.strictObject(Object.fromEntries(Object.entries(fields).map(([key, type]) => [key, types[type]])))
}

export class Contributions {
  private readonly rates = new Map<string,{ until:number; count:number }>()

  constructor(
    private readonly registry: Extensions,
    private readonly events: EventBus,
    private readonly storage: PluginStorage,
    private readonly log: Logger,
  ) {}

  register({ root, manifest }: Package, host: PluginProcess) {
    const owner = manifest.id
    for (const declaration of manifest.contributions) {
      const id = owner + '.' + declaration.id
      const base = { owner, id }
      switch (declaration.kind) {
        case 'event':
          this.registry.add('event', { ...base, declaration, schema: record(declaration.payload) })
          break
        case 'theme': {
          const theme = themeSchema.parse(JSON.parse(readAsset(root, declaration.file)))
          this.registry.add('theme', { ...base, declaration, theme: { ...theme, id } })
          break
        }
        case 'skill': {
          const skill = loadSkill(root, declaration.folder + '/SKILL.md', 'plugin', id)
          this.registry.add('skill', { ...base, declaration, skill })
          break
        }
        case 'setting':
          this.registry.add('setting', { ...base, declaration, value: declaration.default })
          break
        case 'interface':
          this.registry.add('interface', { ...base, declaration, entry: manifest.interface! })
          break
        default:
          this.registry.add(declaration.kind, { ...base, declaration, invoke: this.handler(declaration, host) })
      }
    }
  }

  private handler<K extends Operation>(declaration: Declaration<Operation> & { kind: K }, host: PluginProcess) {
    return async (input: Input<K>): Promise<Output<K>> => {
      const spec = operations[declaration.kind]
      const args = spec.input.parse(input)
      if ('params' in declaration) record(declaration.params).parse(args)
      if ('input' in declaration) record(declaration.input).parse(args)
      const output = await host.invoke(declaration.id, args)
      return spec.output.parse(output) as Output<K>
    }
  }

  effect({ manifest }: Package, effect: Effect) {
    const { permissions, id } = manifest
    if (effect.type === 'set' && permissions.includes('storage')) {
      return this.storage.set(id, effect.key, effect.value)
    }
    if (effect.type === 'log' && permissions.includes('log')) {
      return this.log.info('Plugin message', { plugin: id, detail: effect.message })
    }
    if (effect.type === 'emit' && permissions.includes('events.emit')) {
      const now = Date.now()
      let rate = this.rates.get(id)
      if (!rate || rate.until <= now) {
        rate = { until:now + 1000,count:0 }
        this.rates.set(id,rate)
      }
      if (++rate.count > 32) return
      const name = id + '.' + effect.event
      const entry = this.registry.get('event', name)
      if (entry?.owner === id) {
        entry.schema.parse(effect.payload)
        this.events.publish({ type: 'extension.event', payload: { id: name, payload: effect.payload } })
        return
      }
    }
    throw new Error('Denied plugin capability')
  }
}
