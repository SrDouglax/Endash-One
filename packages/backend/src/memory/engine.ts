import { nextRevision } from '../revision.js'
import type { Ledger } from '../ai/ledger.js'
import { randomUUID } from 'node:crypto'
import { defineManifest } from '@endash/plugin-sdk'
import type { MemoryRecord, Params, Result } from '@endash/protocol'
import type { Home } from '../home.js'
import type { EventBus } from '../events.js'
import type { Extensions } from '../extensions/registry.js'
import type { TrustedPlugin } from '../plugins/trusted.js'
import type { CredentialVault } from '../core/vault.js'
import { Rejected } from '../ai/errors.js'
import { scrub } from '../privacy.js'
import { Archive } from './source.js'
import { MemoryIndex } from './index.js'

function scrubArchive(content: string) {
  try {
    return JSON.stringify(JSON.parse(content),(key,value) => {
      if (/secret|password|token|key/i.test(key)) return '[redacted]'
      return typeof value === 'string' ? scrub(value) : value
    },2)
  } catch { return scrub(content) }
}

export interface Memory {
  write(input: Params<'memory.write'>): MemoryRecord
  search(query: string, limit?: number): Promise<Result<'memory.search'>>
  recall(id: string): MemoryRecord | null
  forget(id: string): void
}

export class MemoryEngine implements Memory, TrustedPlugin {
  readonly manifest = defineManifest({
    id:'endash.memory', name:'memory.title', version:'1.0.0', engine:'^1', backend:'index.js',permissions:[],
    contributions:['keyword','graph','semantic'].map(id => ({ id,kind:'retriever',description:'memory.' + id })),
  })
  settings: Params<'memory.configure'> = { embedding: null, revision: 0 }
  readonly archive: Archive
  private readonly index: MemoryIndex

  constructor(home: Home, private readonly events: EventBus, private readonly registry: Extensions, vault: CredentialVault,ledger:Ledger) {
    this.archive = new Archive(home.memory,events)
    this.index = new MemoryIndex(home,vault,ledger)
    this.index.restore(this.archive.entries())
    let live = false
    events.subscribe(0,event => {
      if (event.type !== 'memory.embedding') return
      this.settings = { revision: 0, ...event.payload }
      if (live) this.index.configure(this.settings.embedding)
    })
    this.index.configure(this.settings.embedding)
    live = true
  }

  activate(registry: Extensions) {
    for (const declaration of this.manifest.contributions) {
      if (declaration.kind !== 'retriever') continue
      const owner = this.manifest.id
      registry.add('retriever',{ owner,id: owner + '.' + declaration.id,declaration,
        invoke:async ({query,limit}) => {
          if (declaration.id === 'keyword') return this.index.keyword(query,limit)
          if (declaration.id === 'graph') return this.index.graph(query,limit)
          return this.index.semantic(query,limit)
        },
      })
    }
  }

  configure(config: Params<'memory.configure'>) {
    const embedding = config.embedding
    if (embedding) {
      if (!embedding.endpoint && embedding.provider !== 'endash.providers.openai') throw new Rejected('memory.invalidEndpoint')
      const url = new URL(embedding.endpoint ?? 'https://api.openai.com/v1/embeddings')
      if (url.username || url.password || url.search || url.hash ||
        (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['127.0.0.1','localhost'].includes(url.hostname)))) {
        throw new Rejected('memory.invalidEndpoint')
      }
    }
    const revision = nextRevision(this.settings.revision, config.revision)
    this.events.publish({ type: 'memory.embedding', payload: { ...config, revision } })
  }

  rebuild() {
    this.archive.reload()
    const count = this.index.rebuild(this.archive.entries())
    this.events.publish({ type:'memory.rebuilt',payload:{ count } })
    return count
  }

  write(input: Params<'memory.write'>) {
    const content = input.title === 'context.archive' && input.content.startsWith('[')
      ? scrubArchive(input.content) : scrub(input.content)
    const duplicate = this.index.find(content)
    if (!input.id && duplicate && !input.supersedes) {
      const existing = this.recall(duplicate)
      if (existing) return existing
    }
    if (input.supersedes && (input.supersedes === input.id || !this.recall(input.supersedes))) {
      throw new Rejected('memory.invalidPredecessor')
    }
    const record = this.archive.write({
      id:input.id ?? randomUUID(), content, title:scrub(input.title ?? (content.trim().slice(0,100) || 'memory.entry')),
      expires:input.expires, importance:input.importance ?? 0.5, entities:(input.entities ?? []).map(scrub),
      relations:(input.relations ?? []).map(r => ({ from:scrub(r.from),type:scrub(r.type),to:scrub(r.to) })),
      supersedes:input.supersedes,
    })
    this.index.put(record)
    if (record.supersedes) this.forget(record.supersedes)
    return record
  }

  recall(id: string) {
    const record = this.archive.read(id)
    return record?.expires && Date.parse(record.expires) <= Date.now() ? null : record
  }

  forget(id: string) {
    this.archive.forget(id)
    this.index.remove(id)
  }

  undo(id: string) {
    const record = this.archive.undo(id)
    if (record) this.index.put(record)
    else this.index.remove(id)
    return record
  }

  async search(query: string, limit = 10) {
    const ranked = new Map<string, number>()
    const groups = await Promise.allSettled(this.registry.list('retriever')
      .map(r => r.invoke({ query:scrub(query),limit:limit*4 })))
    for (const group of groups) {
      if (group.status === 'rejected') continue
      for (const result of group.value) {
        if (result.score > 0) ranked.set(result.id,(ranked.get(result.id) ?? 0) + Math.min(1,result.score))
      }
    }
    const hits: Result<'memory.search'> = []
    for (const [id, relevance] of ranked) {
      const item = this.recall(id)
      if (!item) continue
      const age = Math.max(0,Date.now()-Date.parse(item.updated)) / 86400000
      hits.push({ ...item, score: relevance + item.importance * 0.25 + 0.2/(1+age/30) })
    }
    return hits.sort((a,b) => b.score-a.score).slice(0,limit)
  }

  close() { this.index.close() }
}
