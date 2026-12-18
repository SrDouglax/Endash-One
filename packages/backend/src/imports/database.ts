import { spawn } from 'node:child_process'
import { lstatSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import { safe } from './files.js'

const tables =
  "SELECT name FROM sqlite_schema WHERE type='table' AND sql NOT LIKE 'CREATE VIRTUAL TABLE%' AND lower(name) IN ('orchestration_events','event_log','events','domain_events') LIMIT 1"

function table(value: unknown) {
  if (typeof value !== 'string' || !/^(orchestration_events|event_log|events|domain_events)$/i.test(value))
    throw new Error('import.unsupportedT3')
  return '"' + value + '"'
}

function hasWal(path: string) {
  if (!safe(path) || lstatSync(path + '-journal', { throwIfNoEntry: false })?.size)
    throw new Error('import.unsafeSource')
  const wal = path + '-wal'
  const info = lstatSync(wal, { throwIfNoEntry: false })
  if (info && !safe(wal)) throw new Error('import.unsafeSource')
  return !!info?.size
}

function immutable(path: string) {
  const db = new DatabaseSync(pathToFileURL(path).href + '?immutable=1', { readOnly: true })
  db.exec('PRAGMA trusted_schema=OFF')
  return db
}

async function* snapshot(path: string, sql: string) {
  const child = spawn(
    '/usr/bin/bwrap',
    [
      '--unshare-all',
      '--die-with-parent',
      '--cap-drop',
      'ALL',
      '--ro-bind',
      '/usr',
      '/usr',
      '--symlink',
      'usr/lib',
      '/lib',
      '--symlink',
      'usr/lib64',
      '/lib64',
      '--tmpfs',
      '/tmp',
      '--dev',
      '/dev',
      '--ro-bind',
      path,
      '/tmp/db',
      '--ro-bind',
      path + '-wal',
      '/tmp/db-wal',
      '--chdir',
      '/tmp',
      '--',
      '/usr/bin/sqlite3',
      '-init',
      '/dev/null',
      '-safe',
      '-readonly',
      '-json',
      '/tmp/db',
      'PRAGMA trusted_schema=OFF;' + sql,
    ],
    { stdio: ['ignore', 'pipe', 'ignore'] },
  )
  const exit = new Promise<boolean>((resolve) => {
    child.once('error', () => resolve(false))
    child.once('close', (code) => resolve(code === 0))
  })
  try {
    for await (const line of createInterface({ input: child.stdout, crlfDelay: Infinity })) {
      const row = line.replace(/^\[/, '').replace(/[,\]]$/, '')
      if (row) yield row
    }
    if (!(await exit)) throw new Error('import.snapshotFailed')
  } finally {
    child.kill()
  }
}

async function scalar(path: string, sql: string) {
  let row
  for await (const line of snapshot(path, sql)) row = JSON.parse(line)
  if (!row) throw new Error('import.unsupportedT3')
  return Object.values(row)[0]
}

export async function countEvents(path: string) {
  if (hasWal(path)) {
    const name = table(await scalar(path, tables))
    return Number(await scalar(path, 'SELECT count(*) FROM ' + name))
  }
  const db = immutable(path)
  try {
    const name = table(db.prepare(tables).get()?.name)
    return Number(db.prepare('SELECT count(*) AS n FROM ' + name).get()?.n)
  } finally {
    db.close()
  }
}

export async function* events(path: string) {
  if (hasWal(path)) {
    const name = table(await scalar(path, tables))
    yield* snapshot(path, 'SELECT * FROM ' + name)
    return
  }
  const db = immutable(path)
  try {
    const name = table(db.prepare(tables).get()?.name)
    const rows = db.prepare('SELECT * FROM ' + name)
    rows.setReadBigInts(true)
    for (const row of rows.iterate())
      yield JSON.stringify(row, (_, value) =>
        typeof value === 'bigint' ? (Number.isSafeInteger(Number(value)) ? Number(value) : value.toString()) : value,
      )
  } finally {
    db.close()
  }
}
