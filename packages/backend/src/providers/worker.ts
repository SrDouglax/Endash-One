import { bwrap, systemPath } from '../core/sandbox.js'
import { spawn } from 'node:child_process'
import { accessSync, constants, statSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { Rejected } from '../ai/errors.js'

export function executable(name: string) {
  const directories = isAbsolute(name) ? ['/'] : (process.env.PATH ?? '').split(':')
  for (const dir of directories) {
    if (!isAbsolute(dir)) continue
    const file = isAbsolute(name) ? name : join(dir, name)
    try {
      accessSync(file, constants.X_OK)
      if (statSync(file).isFile()) return file
    } catch {}
  }
}

export function worker(sandbox: string[], path: string, args: string[], extra: NodeJS.ProcessEnv = {}) {
  const child = spawn(bwrap, [...sandbox, path, ...args], {
    stdio: 'pipe',
    env: { ...extra, PATH: systemPath, LANG: process.env.LANG },
  })
  child.stderr.resume()
  child.stdin.on('error', () => {})
  child.on('error', () => child.stdout.destroy(new Rejected('providers.workerFailed')))
  return child
}
