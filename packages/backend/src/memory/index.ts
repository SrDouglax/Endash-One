import type { Ledger } from '../ai/ledger.js'
import { Rejected } from '../ai/errors.js'
import Database from 'better-sqlite3'
import * as vec from 'sqlite-vec'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import type { MemoryRecord, Params } from '@endash/protocol'
import type { Output } from '@endash/plugin-sdk'
import type { Home } from '../home.js'
import type { CredentialVault } from '../core/vault.js'
import { z } from 'zod'

type Hit = Output<'retriever'>[number]
type Embedding = Params<'memory.configure'>['embedding']

function digest(content: string) {
  return createHash('sha256').update(content.trim().replace(/\s+/g, ' ')).digest('hex')
}

export class MemoryIndex {
  private readonly db: Database.Database
  private embedding: Embedding = null
  private readonly abort = new AbortController()

  private readonly timer: NodeJS.Timeout
  private indexing = false

  constructor(
    home: Home,
    private readonly vault: CredentialVault,
    private readonly ledger: Ledger,
  ) {
    this.timer = setInterval(() => void this.indexNext().catch(() => {}), 5000).unref()
    this.db = new Database(join(home.state, 'memory.sqlite'))
    this.db.pragma('journal_mode = WAL')
    vec.load(this.db)
    this.db.exec(`
      CREATE VIRTUAL TABLE IF NOT EXISTS words USING fts5(id UNINDEXED, title, body, entities);
      CREATE TABLE IF NOT EXISTS metadata(config TEXT);
      CREATE TABLE IF NOT EXISTS notes(id TEXT PRIMARY KEY, hash TEXT, revision TEXT, vector BLOB);
      CREATE INDEX IF NOT EXISTS fingerprints ON notes(hash);
      CREATE TABLE IF NOT EXISTS edges(id TEXT, source TEXT, relation TEXT, target TEXT);
      CREATE INDEX IF NOT EXISTS sources ON edges(source);
      CREATE INDEX IF NOT EXISTS targets ON edges(target);
    `)
  }

  configure(embedding: Embedding) {
    this.embedding = embedding
    const config = JSON.stringify(embedding)
    if (this.db.prepare('SELECT config FROM metadata').pluck().get() === config) return
    this.db.transaction(() => {
      this.db.exec('UPDATE notes SET vector=NULL; DELETE FROM metadata')
      this.db.prepare('INSERT INTO metadata VALUES (?)').run(config)
    })()
  }

  find(content: string) {
    return this.db.prepare('SELECT id FROM notes WHERE hash=?').pluck().get(digest(content)) as string | undefined
  }

  remove(id: string) {
    for (const table of ['notes', 'words', 'edges']) this.db.prepare('DELETE FROM ' + table + ' WHERE id=?').run(id)
  }

  put(entry: MemoryRecord) {
    this.db.transaction(() => {
      const { id, title, content, entities, relations, revision } = entry
      this.remove(id)
      this.db.prepare('INSERT INTO notes(id,hash,revision) VALUES (?,?,?)').run(id, digest(content), revision)
      this.db.prepare('INSERT INTO words VALUES (?,?,?,?)').run(id, title, content, entities.join(' '))
      const add = this.db.prepare('INSERT INTO edges VALUES (?,?,?,?)')
      for (const name of entities) add.run(id, name.toLowerCase(), 'mentions', name.toLowerCase())
      for (const edge of relations) add.run(id, edge.from.toLowerCase(), edge.type, edge.to.toLowerCase())
    })()
  }

  restore(records: Iterable<MemoryRecord>) {
    const revisions = new Map(
      (this.db.prepare('SELECT id,revision FROM notes').all() as { id: string; revision: string }[]).map((r) => [
        r.id,
        r.revision,
      ]),
    )
    this.db.transaction(() => {
      for (const record of records) {
        if (revisions.get(record.id) !== record.revision || this.find(record.content) !== record.id) this.put(record)
        revisions.delete(record.id)
      }
      for (const id of revisions.keys()) this.remove(id)
    })()
  }

  rebuild(records: Iterable<MemoryRecord>) {
    return this.db.transaction(() => {
      this.db.exec('DELETE FROM notes; DELETE FROM words; DELETE FROM edges')
      let count = 0
      for (const record of records) {
        this.put(record)
        count++
      }
      return count
    })()
  }

  keyword(query: string, limit: number) {
    const terms = query.match(/[\p{L}\p{N}_]+/gu)?.slice(0, 40)
    if (!terms) return []
    const rows = this.db
      .prepare('SELECT id, body AS text FROM words WHERE words MATCH ? ORDER BY rank LIMIT ?')
      .all(terms.map((t) => '"' + t + '"').join(' OR '), limit) as Hit[]
    return rows.map((row, i) => ({ ...row, score: 1 / (1 + i * 0.15) }))
  }

  graph(query: string, limit: number) {
    return this.db
      .prepare(
        `
      WITH related AS (SELECT * FROM edges WHERE instr(?,source)>0 OR instr(?,target)>0 OR relation=?)
      SELECT e.id, '' AS text, max(CASE WHEN e.id=r.id THEN 1.0 ELSE 0.5 END) AS score
      FROM edges e JOIN related r ON e.source IN (r.source,r.target) OR e.target IN (r.source,r.target)
      GROUP BY e.id ORDER BY score DESC LIMIT ?
    `,
      )
      .all(query.toLowerCase(), query.toLowerCase(), query.toLowerCase(), limit) as Hit[]
  }

  private async vector(text: string, config: NonNullable<Embedding>) {
    if (process.env.ENDASH_OFFLINE) throw new Rejected('models.unreachable')
    await this.ledger.policy.wait(this.abort.signal)
    if (config !== this.embedding) throw new Rejected('memory.invalidEndpoint')
    const key =
      !config.endpoint && config.provider === 'endash.providers.openai'
        ? await this.vault.get(config.provider)
        : undefined
    if (!config.endpoint && !key) throw new Rejected('providers.missingKey')
    const url = config.endpoint ?? 'https://api.openai.com/v1/embeddings'
    const started = Date.now()
    const response = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.any([this.abort.signal, AbortSignal.timeout(15000)]),
      headers: { 'content-type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}) },
      body: JSON.stringify({ model: config.model, input: text }),
    })
    if (!response.ok) throw new Rejected('providers.requestFailed')
    const json = z.object({
      usage: z
        .object({ total_tokens: z.int().nonnegative().optional(), cost: z.number().nonnegative().optional() })
        .optional(),
      data: z.array(z.object({ embedding: z.array(z.number()).min(1) })).min(1),
    })
    const result = json.parse(await response.json())
    this.abort.signal.throwIfAborted()
    this.ledger.record(
      null,
      config,
      { input: result.usage?.total_tokens, output: 0, usd: result.usage?.cost },
      Math.max(0, Date.now() - started),
    )
    return Buffer.from(new Float32Array(result.data[0]!.embedding).buffer)
  }

  private async indexNext() {
    const config = this.embedding
    if (!config || this.indexing || process.env.ENDASH_OFFLINE) return
    const row = this.db
      .prepare('SELECT revision,body FROM words JOIN notes ON words.id=notes.id WHERE vector IS NULL LIMIT 1')
      .get() as { revision: string; body: string } | undefined
    if (!row) return
    this.indexing = true
    try {
      const value = await this.vector(row.body, config)
      if (config === this.embedding)
        this.db.prepare('UPDATE notes SET vector=? WHERE revision=?').run(value, row.revision)
    } finally {
      this.indexing = false
    }
  }

  async semantic(query: string, limit: number) {
    const config = this.embedding
    if (!config) return []
    const vector = await this.vector(query, config)
    if (config !== this.embedding) return []
    return this.db
      .prepare(
        `SELECT id,'' AS text,1-vec_distance_cosine(vector,?) AS score
      FROM notes WHERE length(vector)=? ORDER BY score DESC LIMIT ?`,
      )
      .all(vector, vector.length, limit) as Hit[]
  }

  close() {
    clearInterval(this.timer)
    this.abort.abort()
    this.embedding = null
    this.db.close()
  }
}
