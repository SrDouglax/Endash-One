import { once } from 'node:events'
import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { scrub } from '../privacy.js'
import { ImportedNotes } from '../memory/import.js'
import { Inventory } from './scan.js'
import { mcpConfigs } from './files.js'
import { adapter, type Request, type Update } from './channel.js'
import { read } from './read.js'

function finish(message: Update) {
  process.send!(message, () => process.exit(0))
}

function skill(root: string, source: string, path: string, content: string) {
  const name = basename(dirname(path))
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) return
  const folder = join(root, source + '-' + name)
  if (realpathSync(root) !== root || existsSync(folder)) return
  mkdirSync(folder, { mode: 0o700 })
  writeFileSync(join(folder, 'SKILL.md'), content, { flag: 'wx', mode: 0o600 })
}

async function run(job: Request): Promise<Update> {
  if (job.action === 'mcp') {
    const { source, agentId } = job.input
    if (!agentId || source === 't3' || !job.project) return { type: 'error', key: 'import.unsupported' }
    return { type: 'mcp', result: mcpConfigs(job.home, source, agentId, job.project) }
  }
  const scan = new Inventory(job)
  if (job.action === 'preview') return scan.preview()
  const { itemIds, kinds, source } = job.input
  const { report, candidates } = scan
  const selected = new Set(itemIds)
  const known = new Set(candidates.map(({ item }) => item.id))
  if (itemIds?.some((id) => !known.has(id))) return { type: 'error', key: 'import.staleSelection' }
  const convert = adapter(job.formats ?? [])
  const format = source + '.v' + report.version
  const notes = new ImportedNotes(job.layout)
  let processed = 0
  const flush = async () => {
    const changes = await notes.commit()
    const ack = once(process, 'message')
    const update: Update = { type: 'batch', changes, processed, imported: report.imported, skipped: report.skipped }
    process.send!(update)
    const [reply] = await ack
    return reply === 'continue'
  }
  try {
    if (!(await flush())) return { type: 'error', key: 'import.cancelled' }
    for (const {
      path,
      item: { kind, id },
    } of candidates) {
      if ((itemIds || kinds) && !selected.has(id) && !kinds?.includes(kind)) continue
      report.counts[kind] = (report.counts[kind] ?? 0) + 1
      const title = scrub(source + ' ' + basename(path))
      const iterator = read(path, kind)
      try {
        while (true) {
          const next = await iterator.next().catch(() => null)
          if (!next) {
            report.skipped++
            break
          }
          if (next.done) break
          processed++
          let full = false
          for (const { content } of await convert({ format, content: next.value })) {
            if (!content.trim()) continue
            if (kind === 'skill') skill(join(job.layout.app, 'skills'), source, path, content)
            full = notes.queue(title, content, [source, kind])
            report.imported++
          }
          if ((full || processed % 128 === 0) && !(await flush())) return { type: 'error', key: 'import.cancelled' }
        }
      } finally {
        await iterator.return(undefined)
      }
    }
    if (!(await flush())) return { type: 'error', key: 'import.cancelled' }
    return { type: 'done', report }
  } finally {
    notes.close()
  }
}

process.on('disconnect', () => process.exit(1))
process.once('message', (job: Request) => {
  void run(job).then(finish, () => finish({ type: 'error', key: 'import.failed' }))
})
