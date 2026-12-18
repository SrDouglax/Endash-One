import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import type { EventDraft } from '@endash/protocol'

export const events = sqliteTable('events', {
  sequence: integer().primaryKey({ autoIncrement: true }),
  id: text().notNull().unique(),
  timestamp: text().notNull(),
  body: text({ mode: 'json' }).$type<EventDraft & { version?:number }>().notNull(),
})

export const lifecycle = sqliteTable('lifecycle', {
  id: integer().primaryKey(),
  starts: integer().notNull(),
  startedAt: text().notNull(),
  running: integer({ mode: 'boolean' }).notNull(),
  sequence: integer().notNull(),
})

export const credentials = sqliteTable('credentials', {
  name: text().primaryKey(),
  ciphertext: text().notNull(),
})

export const initialize = `
  CREATE TABLE IF NOT EXISTS events (
    sequence INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    timestamp TEXT NOT NULL,
    body TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS lifecycle (
    id INTEGER PRIMARY KEY,
    starts INTEGER NOT NULL,
    startedAt TEXT NOT NULL,
    running INTEGER NOT NULL,
    sequence INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS credentials (
    name TEXT PRIMARY KEY NOT NULL,
    ciphertext TEXT NOT NULL
  );
`
