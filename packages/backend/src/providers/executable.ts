import { accessSync, closeSync, constants, openSync, readSync, realpathSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'
import { Rejected } from '../ai/errors.js'

export const startupPath = (process.env.PATH ?? '').split(':').filter(isAbsolute)

export function executable(name: string, directories = startupPath) {
  for (const dir of isAbsolute(name) ? ['/'] : directories) {
    const file = isAbsolute(name) ? name : join(dir, name)
    try {
      accessSync(file, constants.X_OK)
      if (statSync(file).isFile()) return file
    } catch {}
  }
}

export function interpreter(script: string) {
  const fd = openSync(script, 'r')
  const buffer = Buffer.alloc(256)
  let length
  try {
    length = readSync(fd, buffer)
  } finally {
    closeSync(fd)
  }
  if (buffer[0] !== 35 || buffer[1] !== 33) return
  if (length === buffer.length && !buffer.includes(10)) throw new Rejected('providers.invalidExecutable')
  const line = buffer.toString('utf8', 2, length).split('\n', 1)[0]!.trim()
  const [program, ...args] = line.split(/[ \t]+/)
  if (!program || !isAbsolute(program)) throw new Rejected('providers.invalidExecutable')
  if (!['/usr/bin/env', '/bin/env'].includes(program)) return program
  const split = args[0] === '-S'
  const name = args[split ? 1 : 0]
  if (
    !name ||
    (!split && args.length !== 1) ||
    !/^(?:\/|[a-zA-Z0-9_])[a-zA-Z0-9_.+/-]*$/.test(name) ||
    (!isAbsolute(name) && name.includes('/'))
  )
    throw new Rejected('providers.invalidExecutable')
  const path = executable(name, [dirname(script), dirname(realpathSync(script)), ...startupPath])
  if (!path) throw new Rejected('providers.invalidExecutable')
  return path
}
