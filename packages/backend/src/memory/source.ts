import { randomUUID } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { memoryRecord, type MemoryRecord } from '@endash/protocol'
import { z } from 'zod'
import { parse, stringify } from 'yaml'
import { Rejected } from '../ai/errors.js'
import type { EventBus } from '../events.js'

const change = z.object({
  version: z.literal(1),
  id: z.uuid(),
  revision: z.uuid().nullable(),
  timestamp: z.iso.datetime(),
})
export type Change = z.infer<typeof change>

export class Archive {
  private readonly journal: string
  private readonly revisions = new Map<string, Change[]>()

  constructor(
    private readonly root: string,
    private readonly events: EventBus,
  ) {
    this.journal = join(root, 'events.jsonl')
    mkdirSync(join(root, 'entries'), { recursive: true, mode: 0o700 })
    this.reload()
  }

  reload() {
    this.revisions.clear()
    if (!existsSync(this.journal)) return
    const contents = readFileSync(this.journal, 'utf8')
    for (const line of contents.split('\n')) {
      if (!line) continue
      try {
        this.track(change.parse(JSON.parse(line)))
      } catch {
        this.report('memory.invalidJournal')
      }
    }
    if (contents && !contents.endsWith('\n')) appendFileSync(this.journal, '\n')
  }

  private report(key: string) {
    this.events.publish({
      type: 'agent.notice',
      agentId: 'main',
      payload: { agentId: 'main', notice: { key, params: {} } },
    })
  }

  private track(item: Change) {
    const list = this.revisions.get(item.id) ?? []
    list.push(item)
    this.revisions.set(item.id, list)
  }

  imported(changes: Change[]) {
    for (const item of changes) this.track(item)
    this.events.publishMany(
      changes.map(({ id, revision }) => ({ type: 'memory.changed', payload: { id, revision, action: 'write' } })),
    )
  }

  private file(revision: string) {
    return join(this.root, 'entries', revision + '.md')
  }

  private append(id: string, revision: string | null, action: 'write' | 'forget' | 'undo') {
    const item = { version: 1 as const, id, revision, timestamp: new Date().toISOString() }
    appendFileSync(this.journal, JSON.stringify(item) + '\n', { mode: 0o600, flush: true })
    this.track(item)
    this.events.publish({ type: 'memory.changed', payload: { id, revision, action } })
  }

  write(data: Omit<MemoryRecord, 'updated' | 'revision' | 'version'>) {
    const entry = memoryRecord.parse({ ...data, version: 2, revision: randomUUID(), updated: new Date().toISOString() })
    const { content, ...meta } = entry
    writeFileSync(this.file(entry.revision), '---\n' + stringify(meta) + '---\n' + content, {
      flag: 'wx',
      mode: 0o600,
      flush: true,
    })
    this.append(entry.id, entry.revision, 'write')
    return entry
  }

  history(id: string) {
    return (this.revisions.get(id) ?? []).map(({ revision, timestamp }) => ({ revision, timestamp }))
  }

  forget(id: string) {
    if (!this.read(id)) throw new Rejected('memory.unknown')
    this.append(id, null, 'forget')
  }

  undo(id: string) {
    const previous = this.revisions.get(id)?.at(-2)
    if (!previous) throw new Rejected('memory.noRevision')
    this.append(id, previous.revision, 'undo')
    return this.read(id)
  }

  read(id: string) {
    const head = this.revisions.get(id)?.at(-1)
    if (!head?.revision) return null
    const raw = readFileSync(this.file(head.revision), 'utf8')
    const match = /^---\n([\s\S]*?)\n---\n/.exec(raw)
    if (!match) throw new Rejected('memory.invalidMetadata')
    const meta = match[1]!.startsWith('{') ? JSON.parse(match[1]!) : parse(match[1]!, { maxAliasCount: 0 })
    const migrated = meta.version === 1 ? { entities: [], relations: [], importance: 0.5, ...meta, version: 2 } : meta
    return memoryRecord.parse({ ...migrated, id, revision: head.revision, content: raw.slice(match[0].length) })
  }

  *entries() {
    for (const id of this.revisions.keys()) {
      try {
        const value = this.read(id)
        if (value) yield value
      } catch {
        this.report('memory.invalidMetadata')
      }
    }
  }
}
