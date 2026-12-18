import { createHash } from 'node:crypto'
import { closeSync, existsSync, openSync, readFileSync, readSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Home } from '../../home.js'

export class BinaryPins {
  private readonly cache = new Map<string, { stamp: string; hash: string }>()

  constructor(private readonly home: Home) {}

  verify(name: string, path: string, renew = false) {
    const real = realpathSync(path)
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
