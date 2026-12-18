import { retiredProvider } from '../retired.js'
import Database from 'better-sqlite3'
import { join } from 'node:path'
import { catalogModel, type CatalogModel, type Params } from '@endash/protocol'
import type { Home } from '../../home.js'
import { prefix } from './harnesses.js'
import { ClaudeAlias } from './models.js'

class ModelOrder {
  static compare(a: CatalogModel, b: CatalogModel) {
    if (a.provider !== b.provider) return a.provider < b.provider ? -1 : 1
    const dated = ModelOrder.time(b) - ModelOrder.time(a)
    if (dated !== 0) return dated
    const version = ModelOrder.version(b.id, a.id)
    if (version !== 0) return version
    const stamped = ModelOrder.stamp(b.id) - ModelOrder.stamp(a.id)
    if (stamped !== 0) return stamped
    return (a.rank ?? 0) - (b.rank ?? 0)
  }

  private static time(entry: CatalogModel) {
    const stamp = entry.releasedAt ? Date.parse(entry.releasedAt) : NaN
    return Number.isFinite(stamp) ? stamp : 0
  }

  private static stamp(id: string) {
    const day = /(?:^|\D)(20\d{2})-?(\d{2})-?(\d{2})(?:\D|$)/.exec(id)
    return day ? Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3])) : 0
  }

  private static version(left: string, right: string) {
    const parts = (id: string) => (id.match(/\d+(?:\.\d+)?/g) ?? []).filter((part) => part.length < 8).map(Number)
    const a = parts(left)
    const b = parts(right)
    for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
      const delta = (a[index] ?? -1) - (b[index] ?? -1)
      if (delta !== 0) return delta
    }
    return 0
  }
}

export class Catalog {
  private readonly db: Database.Database

  constructor(home: Home) {
    this.db = new Database(join(home.state, 'models.sqlite'))
    this.db.pragma('journal_mode = WAL')
    this.db.exec(`CREATE TABLE IF NOT EXISTS models(
      provider TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, refreshed TEXT NOT NULL,
      PRIMARY KEY(provider,id))`)
    this.clear(retiredProvider)
  }

  replace(id: string, models: CatalogModel[]) {
    const refreshedAt = new Date().toISOString()
    const insert = this.db.prepare('INSERT OR REPLACE INTO models VALUES (?,?,?,?)')
    this.db.transaction(() => {
      this.clear(id)
      models.forEach((item, rank) => insert.run(id, item.id, JSON.stringify(catalogModel.parse({ ...item, rank })), refreshedAt))
    })()
    return { id, count: models.length, refreshedAt }
  }

  clear(provider: string) {
    this.db.prepare('DELETE FROM models WHERE provider = ?').run(provider)
  }

  private get(provider: string, model: string): CatalogModel | undefined {
    const value = this.db.prepare('SELECT data FROM models WHERE provider = ? AND id = ?').pluck().get(provider, model)
    if (typeof value === 'string') return JSON.parse(value)
  }

  private enrich(entry: CatalogModel) {
    const name = entry.provider.slice(prefix.length)
    const vendor = name === 'codex' ? 'openai' : name
    if (!['openai','anthropic','google'].includes(vendor)) return entry
    const router = this.get(prefix + 'openrouter', vendor + '/' + (entry.resolves ? ClaudeAlias.routerId(entry.resolves) : entry.id))
    if (!router) return entry
    return { ...entry,
      contextSize: entry.contextSize ?? router.contextSize,
      inputPrice: entry.inputPrice ?? router.inputPrice, outputPrice: entry.outputPrice ?? router.outputPrice,
      cachedPrice: entry.cachedPrice ?? router.cachedPrice,
      capabilities: [...new Set([...entry.capabilities,...router.capabilities])],
    }
  }

  ids(provider: string): string[] {
    return this.db.prepare('SELECT id FROM models WHERE provider = ? ORDER BY id').pluck().all(provider) as string[]
  }

  window(provider: string, id: string) {
    const entry = this.get(provider,id)
    return entry ? this.enrich(entry).contextSize : null
  }

  price(provider: string, id: string) {
    const stored = this.get(provider, id)
    if (!stored) return
    const { inputPrice, outputPrice, cachedPrice } = this.enrich(stored)
    if (inputPrice === null || outputPrice === null) return
    return { input: inputPrice, output: outputPrice, cached: cachedPrice ?? inputPrice }
  }

  search({ provider, query = '', capability, limit = 50, offset = 0 }: Params<'models.search'>) {
    const pattern = query.toLowerCase().trim()
    const sql = 'SELECT data FROM models' + (provider ? ' WHERE provider = ?' : '') + ' ORDER BY provider,id'
    const rows = this.db.prepare(sql).pluck().all(...(provider ? [provider] : []))
    const matches: CatalogModel[] = []
    for (const raw of rows) {
      const item: CatalogModel = JSON.parse(String(raw))
      if (![item.name,item.id,item.provider].some(value => value.toLowerCase().includes(pattern))) continue
      const result = this.enrich(item)
      if (!capability || result.capabilities.includes(capability)) matches.push(result)
    }
    matches.sort(ModelOrder.compare)
    return { total: matches.length, models: matches.slice(offset,offset + limit) }
  }

  close() {
    this.db.close()
  }
}
