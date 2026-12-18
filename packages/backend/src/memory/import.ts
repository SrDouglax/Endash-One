import { randomUUID } from 'node:crypto'
import { appendFileSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import type { MemoryRecord } from '@endash/protocol'
import type { Home } from '../home.js'
import type { Change } from './source.js'
import { digest, NoteWriter } from './writer.js'

export class ImportedNotes extends NoteWriter {
  private readonly pending = new Map<string, MemoryRecord>()
  private bytes = 0

  constructor(private readonly layout: Home) {
    super(new Database(join(layout.state, 'memory.sqlite'), { fileMustExist: true }))
  }

  queue(title: string, content: string, entities: string[]) {
    const hash = digest(content)
    if (!this.pending.has(hash) && !this.find(content)) {
      this.pending.set(hash, {
        version: 2,
        id: randomUUID(),
        revision: randomUUID(),
        updated: new Date().toISOString(),
        title,
        content,
        entities,
        relations: [],
        importance: 0.5,
      })
      this.bytes += Buffer.byteLength(content)
    }
    return this.pending.size >= 24 || this.bytes >= 256 * 1024
  }

  async commit() {
    const records = [...this.pending.values()]
    if (!records.length) return []
    await Promise.all(
      records.map(({ content, ...meta }) =>
        writeFile(
          join(this.layout.memory, 'entries', meta.revision + '.md'),
          '---\n' + JSON.stringify(meta) + '\n---\n' + content,
          { flag: 'wx', mode: 0o600, flush: true },
        ),
      ),
    )
    const changes: Change[] = records.map(({ id, revision, updated }) => ({
      id,
      revision,
      timestamp: updated,
      version: 1,
    }))
    appendFileSync(join(this.layout.memory, 'events.jsonl'), changes.map((c) => JSON.stringify(c) + '\n').join(''), {
      mode: 0o600,
      flush: true,
    })
    this.db.transaction(() => {
      for (const entry of records) this.insert(entry)
    })()
    this.pending.clear()
    this.bytes = 0
    return changes
  }

  close() {
    this.db.close()
  }
}
