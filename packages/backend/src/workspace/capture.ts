import { randomUUID, createHash } from 'node:crypto'
import { constants, existsSync } from 'node:fs'
import { copyFile, lstat, readdir, open, unlink, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Home } from '../home.js'
import type { Agent } from '@endash/protocol'
import type { PermissionEngine } from '../core/permissions.js'
import { credentialFile } from '../privacy.js'
import { within } from '../ai/graph.js'
import { Rejected } from '../ai/errors.js'

type Snapshot = { id: string; stamp: string; size: number }

export class SnapshotCache {
  private readonly files = new Map<string, Snapshot>()
  private bytes = 0

  constructor(private readonly home: Home) {}

  async take(path: string, stamp: string) {
    const prior = this.files.get(path)
    if (!prior) return
    this.bytes -= prior.size
    this.files.delete(path)
    if (prior.stamp === stamp && existsSync(join(this.home.checkpoints, prior.id))) return prior
    await unlink(join(this.home.checkpoints, prior.id)).catch(() => {})
  }

  async keep(path: string, entry: Snapshot) {
    this.files.set(path, entry)
    this.bytes += entry.size
    while (this.bytes > 256 * 1024 * 1024 || this.files.size > 4096) {
      await this.take(this.files.keys().next().value!, '')
    }
  }

  async clear() {
    for (const path of this.files.keys()) await this.take(path, '')
  }
}
export type Difference = { path: string; id: string; existed: boolean; hash: string }

async function hash(path: string) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const digest = createHash('sha256')
    for await (const chunk of file.createReadStream({ autoClose: false })) digest.update(chunk)
    return digest.digest('hex')
  } finally {
    await file.close()
  }
}

export class Capture {
  private readonly before = new Map<string, Snapshot>()
  private readonly excluded = new Set(['.git', 'node_modules', '.cache', '.codex', '.t3', '.claude'])

  constructor(
    private readonly home: Home,
    private readonly permissions: PermissionEngine,
    private readonly agent: Agent,
    private readonly folder: string,
    private readonly cache: SnapshotCache,
  ) {}

  private async *files(dir: string): AsyncGenerator<{ path: string; stamp: string; size: number }> {
    for (const item of await readdir(dir, { withFileTypes: true })) {
      if (item.isSymbolicLink() || this.excluded.has(item.name)) continue
      if (credentialFile(item.name) && !/\.(?:ts|tsx|js|jsx|go|py|md|rs)$/i.test(item.name)) continue
      const path = join(dir, item.name)
      if (this.permissions.protectedPaths.some((root) => within(root, path)) || this.permissions.sensitive(path))
        continue
      if (
        !within(this.home.worktrees, path) &&
        this.permissions.check({ agentId: this.agent.id, action: 'read', target: path }) === 'deny'
      )
        continue
      if (item.isDirectory()) yield* this.files(path)
      if (!item.isFile()) continue
      const stat = await lstat(path, { bigint: true })
      if (stat.isFile() && stat.nlink === 1n) {
        yield { path, size: Number(stat.size), stamp: [stat.ino, stat.size, stat.ctimeNs].join('/') }
      }
    }
  }

  private eligible() {
    return !within(this.folder, homedir()) && !within(this.folder, this.home.state)
  }

  async begin() {
    if (!this.eligible()) return
    let copied = 0
    try {
      for await (const { path, stamp, size } of this.files(this.folder)) {
        const cached = await this.cache.take(path, stamp)
        if (cached) {
          this.before.set(path, cached)
          continue
        }
        const id = randomUUID()
        const destination = join(this.home.checkpoints, id)
        const source = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
        try {
          const fd = '/proc/self/fd/' + source.fd
          if ((await realpath(fd)) !== path) throw new Rejected('permissions.pathChanged')
          try {
            await copyFile(fd, destination, constants.COPYFILE_FICLONE_FORCE)
          } catch {
            copied += size
            if (copied > 256 * 1024 * 1024) throw new Rejected('checkpoint.sizeLimit')
            await copyFile(fd, destination)
          }
          this.before.set(path, { id, stamp, size })
        } finally {
          await source.close()
        }
      }
    } catch (error) {
      for (const { id } of this.before.values()) await unlink(join(this.home.checkpoints, id))
      throw error
    }
  }

  async *changes(): AsyncGenerator<Difference> {
    if (!this.eligible()) return
    if (existsSync(this.folder))
      for await (const { path, stamp } of this.files(this.folder)) {
        const prior = this.before.get(path)
        this.before.delete(path)
        if (prior?.stamp === stamp) await this.cache.keep(path, prior)
        else yield { path, id: prior?.id ?? randomUUID(), existed: !!prior, hash: await hash(path) }
      }
    for (const [path, prior] of this.before) {
      if (!existsSync(path)) yield { path, id: prior.id, existed: true, hash: 'deleted' }
      else await unlink(join(this.home.checkpoints, prior.id))
    }
  }
}
