import { createHash } from 'node:crypto'
import { lstatSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import type { ImportItem } from '@endash/protocol'
import { scrub } from '../privacy.js'
import { inventory } from './files.js'
import { countEvents } from './database.js'
import { signature, versions, type Request, type Report, type Update } from './channel.js'

function stamp(path: string) {
  return signature(lstatSync(path, { bigint: true, throwIfNoEntry: false }))
}

export class Inventory {
  readonly report: Report
  readonly candidates: { path: string; item: ImportItem }[] = []
  private readonly watched = new Map<string, string | null>()
  readonly fingerprint: string
  constructor(private readonly job: Request) {
    const {
      home,
      input: { source, agentId },
      project,
    } = job
    this.report = { source, version: versions[source], counts: {}, imported: 0, skipped: 0 }
    const root = join(home, '.' + source)
    const hash = createHash('sha256')
    const watch = (path: string) => {
      if (job.action === 'preview' && this.watched.size <= 64) this.watched.set(path, stamp(path))
    }
    for (const { path, kind } of inventory(home, source, project, watch)) {
      const scope =
        kind === 'instructions' && project && dirname(path) === project && project !== root ? 'project' : 'home'
      const name = scrub(relative(scope === 'project' ? project! : root, path))
      const stat = stamp(path)
      if (!stat) continue
      const fields = [source, agentId, path, kind, ...stat.split('/')]
      if (kind === 'database') {
        for (const ext of ['-wal', '-journal']) {
          watch(path + ext)
          const sidecar = stamp(path + ext)
          if (sidecar) fields.push(ext, sidecar)
        }
      }
      const id = createHash('sha256').update(JSON.stringify(fields)).digest('hex')
      hash.update(id)
      this.candidates.push({ path, item: { id, kind, scope, name } })
    }
    this.fingerprint = hash.digest('hex')
  }

  async preview(): Promise<Update> {
    const { fingerprint, report, candidates } = this
    const stamps = this.watched.size <= 64 ? [...this.watched] : undefined
    if (this.job.fingerprint === fingerprint) return { type: 'preview', total: candidates.length, fingerprint, stamps }
    for (const { path, item } of candidates) {
      report.counts[item.kind] = (report.counts[item.kind] ?? 0) + 1
      if (item.kind === 'database') {
        try {
          report.counts.events = await countEvents(path)
        } catch {
          report.skipped++
        }
      }
    }
    const offset = this.job.input.offset ?? 0
    const items = candidates.slice(offset, offset + 1000).map((row) => row.item)
    const next = offset + items.length
    return {
      type: 'preview',
      total: candidates.length,
      fingerprint,
      stamps,
      result: { ...report, items, totalItems: candidates.length, nextOffset: next < candidates.length ? next : null },
    }
  }
}
