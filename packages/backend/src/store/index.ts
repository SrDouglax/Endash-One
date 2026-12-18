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
  return eventSchema.parse({ ...body, ...fields })
}

function project(db: BetterSQLite3Database, event: BackendEvent) {
  const { sequence, timestamp } = event
  switch (event.type) {
    case 'server.started':
      db.insert(lifecycle).values({ id: 1, starts: 1, startedAt: timestamp, running: true, sequence })
        .onConflictDoUpdate({
          target: lifecycle.id,
          set: { starts: sql`${lifecycle.starts} + 1`, startedAt: timestamp, running: true, sequence },
        }).run()
      break
    case 'server.stopped':
      db.update(lifecycle).set({ running: false, sequence }).run()
      break
    default:
      db.update(lifecycle).set({ sequence }).run()
  }
}

export class SQLiteStore implements Store {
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
      this.db.transaction(tx => {
        tx.delete(lifecycle).run()
        for (const event of this.readAfter(0)) project(tx, event)
      })
    } catch (error) {
      this.close()
      throw error
    }
  }

  *readAfter(sequence: number): Iterable<BackendEvent> {
    const pageSize = 256
    while (true) {
      const page = this.db.select().from(events).where(gt(events.sequence, sequence))
        .orderBy(asc(events.sequence)).limit(pageSize).all()
      for (const row of page) {
        sequence = row.sequence
        yield decode(row)
      }
      if (page.length < pageSize) return
    }
  }

  append(body: EventDraft) {
    return this.db.transaction(tx => {
      const row = tx.insert(events).values({
        id: randomUUID(), timestamp: new Date().toISOString(), body,
      }).returning().get()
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
