import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import Database from 'better-sqlite3'
import { constants, copyFileSync, mkdtempSync, rmSync, readFileSync, createReadStream } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { parse } from 'smol-toml'
import { safe } from './files.js'

export function* t3(path: string, preview: boolean) {
  if (preview) {
    const query = (sql: string) => execFileSync('sqlite3',['-init','/dev/null','-readonly',
      pathToFileURL(path).href+'?immutable=1',sql],{ encoding:'utf8',stdio:'pipe' }).trim()
    const tables = query("SELECT name FROM sqlite_master WHERE type='table'").split('\n')
    const table = tables.find(name => /^(orchestration_events|event_log|events|domain_events)$/i.test(name))
    if (!table) throw new Error('import.unsupportedT3')
    yield query('SELECT count(*) FROM "'+table+'"')
    return
  }
  const dir = mkdtempSync(join(tmpdir(),'endash-import-'))
  const copy = join(dir,'state.sqlite')
  try {
    for (const suffix of ['','-wal']) {
      if (safe(path+suffix)) copyFileSync(path+suffix,copy+suffix,constants.COPYFILE_FICLONE)
    }
    const db = new Database(copy,{ readonly:true })
    try {
      const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").pluck().all() as string[]
      const table = tables.find(name => /^(orchestration_events|event_log|events|domain_events)$/i.test(name))
      if (!table) throw new Error('import.unsupportedT3')
      for (const row of db.prepare('SELECT * FROM "'+table+'"').iterate()) yield JSON.stringify(row)
    } finally {
      db.close()
    }
  } finally {
    rmSync(dir,{ recursive:true,force:true })
  }
}

export async function* read(path: string,kind: string) {
  if (!safe(path)) return
  if (kind === 'database') {
    yield* t3(path,false)
  } else if (path.endsWith('.jsonl')) {
    const lines = createInterface({ input:createReadStream(path),crlfDelay:Infinity })
    for await (const line of lines) {
      if (!line.trim()) continue
      const event = JSON.parse(line)
      if (event.type === 'response_item' && event.payload?.type === 'message') {
        const text = event.payload.content?.map((p:{ text?:string }) => p.text).filter(Boolean).join('\n')
        if (text) yield text
      } else if (kind === 'memory') yield line
    }
  } else {
    const text = readFileSync(path,'utf8')
    if (kind === 'configuration') {
      const { model,model_reasoning_effort,approval_policy,sandbox_mode } = parse(text)
      yield JSON.stringify({ model,model_reasoning_effort,approval_policy,sandbox_mode })
    } else yield text
  }
}
