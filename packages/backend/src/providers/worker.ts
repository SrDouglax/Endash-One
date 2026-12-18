import { spawn } from 'node:child_process'
import { accessSync, constants } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { Rejected } from '../ai/errors.js'

export function executable(name: string) {
  for (const dir of (process.env.PATH ?? '').split(':')) {
    if (!isAbsolute(dir)) continue
    const file = isAbsolute(name) ? name : join(dir, name)
    try {
      accessSync(file, constants.X_OK)
      return file
    } catch {}
  }
}

export function worker(path: string, args: string[], cwd: string) {
  const child = spawn(path, args, {
    cwd, stdio: 'pipe', env: { HOME: process.env.HOME, PATH: process.env.PATH, LANG: process.env.LANG },
  })
  child.stderr.resume()
  child.stdin.on('error', () => {})
  child.on('error', () => child.stdout.destroy(new Rejected('providers.workerFailed')))
  return child
}
