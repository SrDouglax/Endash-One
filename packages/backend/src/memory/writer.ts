import type Database from 'better-sqlite3'
import { createHash } from 'node:crypto'
import type { MemoryRecord } from '@endash/protocol'

export function digest(content: string) {
  return createHash('sha256').update(content.trim().replace(/\s+/g, ' ')).digest('hex')
}

export class NoteWriter {
  constructor(protected readonly db: Database.Database) {}

  find(content: string) {
    return this.db.prepare('SELECT id FROM notes WHERE hash=?').pluck().get(digest(content)) as string | undefined
  }

  remove(id: string) {
    for (const table of ['notes', 'words', 'edges']) this.db.prepare('DELETE FROM ' + table + ' WHERE id=?').run(id)
  }

  put(entry: MemoryRecord) {
    this.db.transaction(() => {
      if (this.db.prepare('SELECT 1 FROM notes WHERE id=?').get(entry.id)) this.remove(entry.id)
      this.insert(entry)
    })()
  }

  protected insert(entry: MemoryRecord) {
    const { id, title, content, entities, relations, revision } = entry
    this.db.prepare('INSERT INTO notes(id,hash,revision) VALUES (?,?,?)').run(id, digest(content), revision)
    this.db.prepare('INSERT INTO words VALUES (?,?,?,?)').run(id, title, content, entities.join(' '))
    const add = this.db.prepare('INSERT INTO edges VALUES (?,?,?,?)')
    for (const name of entities) add.run(id, name.toLowerCase(), 'mentions', name.toLowerCase())
    for (const edge of relations) add.run(id, edge.from.toLowerCase(), edge.type, edge.to.toLowerCase())
  }
}
