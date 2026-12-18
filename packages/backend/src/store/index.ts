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
  credentials: CredentialStore
  append(event: EventDraft): BackendEvent
  readAfter(sequence: number): Iterable<BackendEvent>
  state(): typeof lifecycle.$inferSelect
  close(): void
}

function decode({ body, ...fields }: typeof events.$inferSelect): BackendEvent {
  const { version = 0, ...draft } = body
  if (version > 1) throw new Error('events.unsupportedVersion')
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
  readonly credentials: CredentialStore

  constructor(home: Home) {
    this.sqlite = new Database(join(home.state, 'endash.sqlite'))
    this.db = drizzle(this.sqlite)
    this.credentials = new SQLiteCredentials(this.db)
    try {
      this.sqlite.pragma('journal_mode = WAL')
      this.sqlite.exec(initialize)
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
          yield decode({ ...fields, body: JSON.parse(raw) })
        } catch {
          console.error('events.invalidRow', row.sequence)
        }
      }
      if (page.length < pageSize) return
    }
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
          body: { ...body, version: 1 },
        })
        .returning()
        .get()
      const event = decode(row)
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
