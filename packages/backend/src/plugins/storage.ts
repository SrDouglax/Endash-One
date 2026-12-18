import { Rejected } from '../ai/errors.js'
import Database from 'better-sqlite3'
import { join } from 'node:path'
import type { Json, Manifest } from '@endash/plugin-sdk'
import type { Home } from '../home.js'

type Steps = Manifest['migrations']
type Values = Record<string, Json>

export interface PluginStorage {
  read(id: string): Values
  set(id: string, key: string, value: Json): void
  migrate(id: string, steps: Steps): void
}

export class PluginDatabase implements PluginStorage {
  private readonly db: Database.Database

  constructor(home: Home) {
    this.db = new Database(join(home.state, 'plugins.sqlite'))
    this.db.pragma('journal_mode = WAL')
    this.db.exec('CREATE TABLE IF NOT EXISTS storage(id TEXT PRIMARY KEY, data TEXT NOT NULL, steps TEXT NOT NULL)')
  }

  read(id: string): Values {
    const row = this.db.prepare('SELECT data FROM storage WHERE id = ?').pluck().get(id)
    return typeof row === 'string' ? JSON.parse(row) : {}
  }

  set(id: string, key: string, value: Json) {
    const data = { ...this.read(id), [key]: value }
    const json = JSON.stringify(data)
    if (Buffer.byteLength(json) > 1024 * 1024) throw new Rejected('plugins.storageFull')
    this.db.prepare('UPDATE storage SET data = ? WHERE id = ?').run(json, id)
  }

  migrate(id: string, steps: Steps) {
    const row = this.db.prepare('SELECT steps FROM storage WHERE id = ?').pluck().get(id)
    const previous: Steps = typeof row === 'string' ? JSON.parse(row) : []
    const data = this.read(id)
    let common = 0
    while (common < Math.min(previous.length, steps.length)
      && JSON.stringify(previous[common]) === JSON.stringify(steps[common])) common++
    const down = previous.slice(common).reverse().map(({ from, to }) => ({ from: to, to: from }))
    for (const { from, to } of [...down, ...steps.slice(common)]) {
      if (!Object.hasOwn(data, from)) continue
      if (Object.hasOwn(data, to)) throw new Rejected('plugins.migrationConflict')
      data[to] = data[from]!
      delete data[from]
    }
    this.db.prepare('INSERT OR REPLACE INTO storage VALUES (?, ?, ?)')
      .run(id, JSON.stringify(data), JSON.stringify(steps))
  }

  reconcile(manifests: Manifest[], finish: () => void) {
    this.db.transaction(() => {
      const ids = this.db.prepare('SELECT id FROM storage').pluck().all() as string[]
      for (const id of ids) this.migrate(id, manifests.find(m => m.id === id)?.migrations ?? [])
      finish()
    })()
  }

  close() {
    this.db.close()
  }
}
