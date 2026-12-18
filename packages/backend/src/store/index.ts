import { Composer } from './composer.js'
import type { Params, Result } from '@endash/protocol'
import { sanitized } from '../events.js'
import { eventVersion, migrate } from './migration.js'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { asc, gt, sql } from 'drizzle-orm'
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import { eventSchema, type BackendEvent, type EventDraft } from '@endash/protocol'
import type { Home } from '../home.js'
import { events, initialize, lifecycle } from './schema.js'
import { SQLiteCredentials, type CredentialStore } from './credentials.js'

export interface Store {
  readonly composer: Composer
  appendMany(drafts: EventDraft[], apply?: () => void): BackendEvent[]
  history(input: Params<'events.history'>): Result<'events.history'>
  credentials: CredentialStore
  append(event: EventDraft): BackendEvent
  readAfter(sequence: number): Iterable<BackendEvent>
  state(): typeof lifecycle.$inferSelect
  close(): void
}

function decode({ body, ...fields }: typeof events.$inferSelect): BackendEvent {
  const { version = 0, ...draft } = body
  if (version > eventVersion(draft.type)) throw new Error('events.unsupportedVersion')
  return eventSchema.parse({ ...draft, ...fields })
}

function project(db: BetterSQLite3Database, event: BackendEvent) {
  const { sequence, timestamp } = event
  switch (event.type) {
    case 'server.started':
      db.insert(lifecycle)
        .values({ id: 1, starts: 1, startedAt: timestamp, running: true, sequence })
        .onConflictDoUpdate({
          target: lifecycle.id,
          set: { starts: sql`${lifecycle.starts} + 1`, startedAt: timestamp, running: true, sequence },
        })
        .run()
      break
    case 'server.stopped':
      db.update(lifecycle).set({ running: false, sequence }).run()
      break
    default:
      db.update(lifecycle).set({ sequence }).run()
  }
}

export class SQLiteStore implements Store {
  private cursor = 0
  private reserved = 0
  private readonly sqlite: Database.Database
  private readonly db: BetterSQLite3Database
  readonly composer: Composer
  readonly credentials: CredentialStore

  constructor(home: Home) {
    this.sqlite = new Database(join(home.state, 'endash.sqlite'))
    this.db = drizzle(this.sqlite)
    this.credentials = new SQLiteCredentials(this.db)
    try {
      this.sqlite.pragma('journal_mode = WAL')
      this.sqlite.exec(initialize)
      this.composer = new Composer(this.sqlite)
      this.sqlite.exec(
        "CREATE INDEX IF NOT EXISTS events_agent ON events(json_extract(body,'$.agentId'),sequence) WHERE json_valid(body)",
      )
      this.sqlite.exec('CREATE TABLE IF NOT EXISTS watermark (id INTEGER PRIMARY KEY, value INTEGER NOT NULL)')
      this.cursor = this.reserved =
        (this.sqlite
          .prepare(
            'SELECT max(value) FROM (SELECT max(sequence) AS value FROM events UNION ALL SELECT value FROM watermark)',
          )
          .pluck()
          .get() as number) || 0
    } catch (error) {
      this.close()
      throw error
    }
  }

  *readAfter(sequence: number): Iterable<BackendEvent> {
    const pageSize = 256
    while (true) {
      const page = this.db
        .select({
          sequence: events.sequence,
          id: events.id,
          timestamp: events.timestamp,
          raw: sql<string>`cast(${events.body} as text)`,
        })
        .from(events)
        .where(gt(events.sequence, sequence))
        .orderBy(asc(events.sequence))
        .limit(pageSize)
        .all()
      for (const row of page) {
        sequence = row.sequence
        const { raw, ...fields } = row
        try {
          const body = migrate(JSON.parse(raw))
          if (body) yield decode({ ...fields, body })
        } catch {
          console.error('events.invalidRow', row.sequence)
        }
      }
      if (page.length < pageSize) return
    }
  }

  history({ agentId, limit = 100, beforeSequence = Number.MAX_SAFE_INTEGER }: Params<'events.history'>) {
    const list: BackendEvent[] = []
    const filter = agentId ? "AND json_extract(body,'$.agentId')=?" : ''
    const query = this.sqlite.prepare(
      `SELECT sequence,id,timestamp,body FROM events WHERE sequence < ? AND json_valid(body) ${filter} ORDER BY sequence DESC`,
    )
    let size = 0
    let cursor: number | null = null
    for (const row of query.iterate(beforeSequence, ...(agentId ? [agentId] : [])) as Iterable<{
      sequence: number
      id: string
      timestamp: string
      body: string
    }>) {
      size += Buffer.byteLength(row.body)
      if (list.length >= limit || (list.length && size > 2 * 1024 * 1024)) {
        cursor = list.at(-1)!.sequence
        break
      }
      try {
        const body = migrate(JSON.parse(row.body))
        if (body) list.push(sanitized(decode({ ...row, body })))
      } catch {
        console.error('events.invalidRow', row.sequence)
      }
    }
    return { events: list.reverse(), beforeSequence: cursor }
  }

  appendMany(drafts: EventDraft[], apply?: () => void) {
    return this.sqlite.transaction(() => {
      apply?.()
      return drafts.map((draft) => this.append(draft))
    })()
  }

  append(body: EventDraft) {
    const sequence = ++this.cursor
    const id = randomUUID()
    const timestamp = new Date().toISOString()
    if (body.type === 'agent.delta') {
      if (sequence > this.reserved) {
        this.reserved = sequence + 1024
        this.sqlite.prepare('INSERT OR REPLACE INTO watermark VALUES(1,?)').run(this.reserved)
      }
      return eventSchema.parse({ ...body, id, timestamp, sequence })
    }
    return this.db.transaction((tx) => {
      const row = tx
        .insert(events)
        .values({
          id,
          timestamp,
          sequence,
          body: { ...body, version: eventVersion(body.type) },
        })
        .returning()
        .get()
      const event = decode(row)
      if (event.type === 'agent.deleted') this.composer.remove(event.payload.agentId)
      if (event.type === 'agent.message' && event.payload.attachments)
        this.composer.retain(event.payload.agentId, event.payload.attachments)
      project(tx, event)
      return event
    })
  }

  state() {
    const state = this.db.select().from(lifecycle).get()
    if (!state) throw new Error('Missing lifecycle projection')
    return state
  }

  close() {
    this.sqlite.close()
  }
}
