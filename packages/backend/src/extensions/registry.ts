import type { Invocation } from '../ai/contracts.js'
import type { z } from 'zod'
import type { Declaration, Input, Kind, Operation, Output, Theme } from '@endash/plugin-sdk'
import type { SkillInfo } from '@endash/protocol'
import type { Session } from '../protocol/registry.js'

export type Skill = SkillInfo & { content: string }
type Contracts = {
  [K in Operation]: { invoke(input: Input<K>, session?: Session, context?: Invocation): Promise<Output<K>> }
} & {
  theme: { theme: Theme }
  skill: { skill: Skill }
  event: { schema: z.ZodType }
  interface: { entry: string }
  setting: { value: Declaration<'setting'>['default'] }
}

export type Entry<K extends Kind> = {
  owner: string
  id: string
  declaration: Declaration<K>
} & Contracts[K] & (K extends 'tool' ? { parameters?: z.ZodObject; agentId?: string; rawSchema?: import("ai").JSONSchema7 } : {})

export interface Extensions {
  add<K extends Kind>(kind: K, entry: Entry<K>): void
  get<K extends Kind>(kind: K, id: string): Entry<K> | undefined
  list<K extends Kind>(kind: K): Entry<K>[]
  remove(owner: string): void
  features(): { id: string; enabled: boolean }[]
}

export class ExtensionRegistry implements Extensions {
  private readonly entries = new Map<string, Entry<Kind>>()

  constructor(private readonly enabled: (id: string) => boolean) {}

  add<K extends Kind>(kind: K, entry: Entry<K>) {
    if (entry.declaration.kind !== kind) throw new Error('Invalid contribution kind')
    const key = kind + '/' + entry.id
    if (this.entries.has(key)) throw new Error('Duplicate contribution')
    this.entries.set(key, entry)
  }

  private active(entry: Entry<Kind>) {
    return !entry.declaration.feature || this.enabled(entry.owner + '.' + entry.declaration.feature)
  }

  get<K extends Kind>(kind: K, id: string) {
    const entry = this.entries.get(kind + '/' + id)
    if (entry && this.active(entry)) return entry as unknown as Entry<K>
  }

  list<K extends Kind>(kind: K) {
    return [...this.entries.values()].filter(e => e.declaration.kind === kind && this.active(e)) as unknown as Entry<K>[]
  }

  features() {
    const ids = new Set<string>()
    for (const { owner, declaration } of this.entries.values()) {
      if (declaration.feature) ids.add(owner + '.' + declaration.feature)
    }
    return Array.from(ids, id => ({ id, enabled: this.enabled(id) }))
  }

  remove(owner: string) {
    for (const [key, entry] of this.entries) {
      if (entry.owner === owner) this.entries.delete(key)
    }
  }
}
