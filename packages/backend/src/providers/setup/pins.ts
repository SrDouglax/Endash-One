import { createHash } from 'node:crypto'
import { closeSync, existsSync, openSync, readFileSync, readSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { within } from '../../ai/graph.js'
import { Rejected } from '../../ai/errors.js'
import { executable, interpreter } from '../executable.js'
import type { Home } from '../../home.js'

export class BinaryPins {
  private readonly cache = new Map<string, { stamp: string; hash: string }>()

  constructor(
    private readonly home: Home,
    private readonly protectedPaths: readonly string[],
  ) {}

  verify(name: string, path: string, renew = false) {
    try {
      this.resolve(name, path, renew)
      return true
    } catch {
      return false
    }
  }

  resolve(name: string, path: string, renew = false) {
    const interpreters: string[] = []
    const seen = new Set<string>()
    for (let file: string | undefined = path; file; file = interpreter(file)) {
      const current = file
      const real = realpathSync(current)
      if (
        seen.has(real) ||
        seen.size >= 5 ||
        dirname(file).includes(':') ||
        !executable(file) ||
        this.protectedPaths.some((root) => within(root, real) || within(root, current))
      )
        throw new Rejected('providers.invalidExecutable')
      const key = seen.size ? name + '.interpreter.' + seen.size : name
      if (!this.matches(key, file, real, renew)) throw new Rejected('providers.binaryChanged')
      if (seen.size) interpreters.push(file)
      seen.add(real)
    }
    return interpreters
  }

  private matches(name: string, path: string, real: string, renew: boolean) {
    const stat = statSync(real, { bigint: true })
    const stamp = [stat.dev, stat.ino, stat.ctimeNs, stat.size].join('/')
    let entry = this.cache.get(real)
    if (entry?.stamp !== stamp) {
      const digest = createHash('sha256')
      const fd = openSync(real, 'r')
      try {
        const chunk = Buffer.alloc(262144)
        let length
        while ((length = readSync(fd, chunk))) digest.update(chunk.subarray(0, length))
      } finally {
        closeSync(fd)
      }
      entry = { stamp, hash: digest.digest('hex') }
      this.cache.set(real, entry)
    }
    const pin = join(this.home.state, 'binary-' + createHash('sha256').update(name).digest('hex'))
    const identity = JSON.stringify([path, real, entry.hash])
    if (renew || !existsSync(pin)) writeFileSync(pin, identity, { mode: 0o600 })
    return identity === readFileSync(pin, 'utf8')
  }
}
