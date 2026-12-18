import { randomUUID } from 'node:crypto'
import { isUtf8 } from 'node:buffer'
import type Database from 'better-sqlite3'
import type { AgentDraft, Attachment, Params } from '@endash/protocol'
import { Rejected } from '../ai/errors.js'
import { nextRevision } from '../revision.js'

export interface Upload extends Attachment {
  data: Buffer
}

const mb = 1024 * 1024

function identify(data: Buffer, type: string) {
  const header = data.subarray(0, 12).toString('hex')
  if (header.startsWith('89504e470d0a1a0a')) return 'image/png'
  if (header.startsWith('ffd8ff')) return 'image/jpeg'
  if (/^47494638(37|39)61/.test(header)) return 'image/gif'
  if (/^52494646.{8}57454250/.test(header)) return 'image/webp'
  if (header.startsWith('255044462d')) return 'application/pdf'
  if (!/^(image\/|application\/pdf)/i.test(type) && !data.includes(0) && isUtf8(data)) return 'text/plain'
  throw new Rejected('attachments.unsupported')
}

export class Composer {
  constructor(private readonly db: Database.Database) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS uploads (
        id TEXT PRIMARY KEY, agent TEXT NOT NULL, name TEXT NOT NULL, mediaType TEXT NOT NULL,
        kind TEXT NOT NULL, data BLOB NOT NULL, sent INTEGER NOT NULL DEFAULT 0,
        created INTEGER NOT NULL DEFAULT (unixepoch())
      );
      CREATE INDEX IF NOT EXISTS uploads_owner ON uploads(agent,sent);
      CREATE TABLE IF NOT EXISTS drafts (
        agentId TEXT PRIMARY KEY, text TEXT NOT NULL, ids TEXT NOT NULL, revision INTEGER NOT NULL
      );
    `)
  }

  upload({ agentId, name, mediaType, data }: Params<'attachments.upload'>): Attachment {
    const bytes = Buffer.from(data, 'base64')
    const size = bytes.length
    if (!size || size > 4 * mb) throw new Rejected('attachments.size')
    this.db
      .prepare(
        `DELETE FROM uploads WHERE agent=? AND sent=0 AND created < unixepoch()-86400
      AND id NOT IN (SELECT value FROM drafts,json_each(drafts.ids) WHERE drafts.agentId=?)`,
      )
      .run(agentId, agentId)
    const staged = this.db
      .prepare('SELECT count(*) AS count,coalesce(sum(length(data)),0) AS size FROM uploads WHERE agent=? AND sent=0')
      .get(agentId) as { count: number; size: number }
    if (staged.count >= 64 || staged.size + size > 32 * mb) throw new Rejected('attachments.quota')
    const type = identify(bytes, mediaType)
    const kind = type.startsWith('image/') ? 'image' : 'file'
    const id = randomUUID()
    this.db
      .prepare('INSERT INTO uploads(id,agent,name,mediaType,kind,data) VALUES(?,?,?,?,?,?)')
      .run(id, agentId, name, type, kind, bytes)
    return { id, name, mediaType: type, size, kind }
  }

  get(agentId: string, id: string) {
    const row = this.db
      .prepare('SELECT id,name,mediaType,kind,data,length(data) AS size FROM uploads WHERE agent=? AND id=?')
      .get(agentId, id) as Upload | undefined
    if (!row) throw new Rejected('attachments.unknown')
    return row
  }

  load(agentId: string, ids: string[]) {
    let size = 0
    return ids.map((id) => {
      const file = this.get(agentId, id)
      size += file.size
      if (size > 8 * mb) throw new Rejected('attachments.size')
      return file
    })
  }

  retain(agentId: string, files: Attachment[]) {
    const update = this.db.prepare('UPDATE uploads SET sent=1 WHERE agent=? AND id=?')
    for (const file of files) if (!update.run(agentId, file.id).changes) throw new Rejected('attachments.unknown')
  }

  discard(agentId: string, id: string) {
    if (this.draft(agentId).attachmentIds.includes(id)) throw new Rejected('attachments.inUse')
    if (!this.db.prepare('DELETE FROM uploads WHERE agent=? AND id=? AND sent=0').run(agentId, id).changes)
      throw new Rejected('attachments.unavailable')
  }

  draft(agentId: string): AgentDraft {
    const row = this.db.prepare('SELECT text,ids,revision FROM drafts WHERE agentId=?').get(agentId) as
      | { text: string; ids: string; revision: number }
      | undefined
    return {
      agentId,
      text: row?.text ?? '',
      attachmentIds: row ? JSON.parse(row.ids) : [],
      revision: row?.revision ?? 0,
    }
  }

  save({ agentId, text, attachmentIds, revision }: AgentDraft) {
    const next = nextRevision(this.draft(agentId).revision, revision)
    if (attachmentIds.length) {
      const length = this.db.prepare('SELECT length(data) FROM uploads WHERE agent=? AND id=?').pluck()
      let size = 0
      for (const id of attachmentIds) {
        const bytes = length.get(agentId, id)
        if (typeof bytes !== 'number') throw new Rejected('attachments.unknown')
        size += bytes
      }
      if (size > 8 * mb) throw new Rejected('attachments.size')
    }
    this.db
      .prepare('INSERT OR REPLACE INTO drafts(agentId,text,ids,revision) VALUES(?,?,?,?)')
      .run(agentId, text, JSON.stringify(attachmentIds), next)
  }

  remove(agentId: string) {
    this.db.prepare('DELETE FROM drafts WHERE agentId=?').run(agentId)
    this.db.prepare('DELETE FROM uploads WHERE agent=?').run(agentId)
  }
}
