import { Capture, SnapshotCache } from './capture.js'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import type { Agent, Workspace } from '@endash/protocol'
import type { EventBus } from '../events.js'
import type { Home } from '../home.js'
import type { ProtectedCore } from '../core/index.js'
import { canonical } from '../core/permissions.js'
import { within } from '../ai/graph.js'
import { notice, Rejected } from '../ai/errors.js'
import { Checkpoints } from './checkpoints.js'
import { Repository } from './git.js'
import { Sandbox, bwrap, systemPath, workerFiles } from '../core/sandbox.js'
import { executable } from '../providers/worker.js'
import { homedir } from 'node:os'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

export class Workspaces {
  private readonly leases = new Map<string, Workspace>()
  readonly snapshots: SnapshotCache
  readonly sandbox: Sandbox
  private readonly repositories: Repository
  readonly checkpoints: Checkpoints

  constructor(
    private readonly home: Home,
    private readonly core: ProtectedCore,
    private readonly events: EventBus,
  ) {
    this.snapshots = new SnapshotCache(home)
    this.sandbox = new Sandbox(home, core.permissions)
    this.repositories = new Repository(home)
    this.checkpoints = new Checkpoints(home, events)
    events.subscribe(0, (event) => {
      if (event.type === 'agent.created' || event.type === 'agent.updated') {
        try {
          this.repositories.root(event.payload.folder)
        } catch {
          return
        }
      }
      if (event.type !== 'workspace.changed') return
      const slot = this.slot(event.payload)
      for (const prior of this.leases.values()) {
        if (this.slot(prior) === slot) this.leases.delete(prior.id)
      }
      this.leases.set(event.payload.id, event.payload)
    })
    for (const lease of this.list())
      if (lease.state === 'active') {
        try {
          this.release(lease.id)
        } catch {
          this.save({ ...lease, state: 'rejected' })
        }
      }
  }

  list() {
    return [...this.leases.values()]
  }

  private slot(item: Workspace) {
    return relative(this.home.worktrees, item.folder).split('/')[0]
  }

  private save(workspace: Workspace) {
    this.events.publish({ type: 'workspace.changed', agentId: workspace.agentId, payload: workspace })
    return workspace
  }

  private active(taskId: string) {
    return this.list().find((item) => item.taskId === taskId && item.state === 'active')
  }

  acquire(agent: Agent, taskId: string) {
    const prior = this.active(taskId)
    if (prior) {
      if (prior.agentId !== agent.id) throw new Rejected('workspace.occupied')
      return prior
    }
    const root = this.repositories.root(agent.folder)
    if (!root) throw new Rejected('workspace.notRepository')
    const id = randomUUID()
    const base = this.repositories.run(root, 'rev-parse', 'HEAD')
    const branch = 'endash/' + id
    const sub = relative(root, agent.folder)
    const pool = this.list().filter((item) => item.root === root && existsSync(item.folder))
    if (pool.some((item) => item.state === 'active' && item.agentId === agent.id))
      throw new Rejected('workspace.occupied')
    const pending = pool.find(
      (item) => item.state === 'pending' && item.agentId === agent.id && item.source === agent.folder,
    )
    if (pending) {
      if (this.repositories.run(pending.folder, 'branch', '--show-current') !== pending.branch)
        throw new Rejected('workspace.branchChanged')
      return this.save({ ...pending, taskId, state: 'active' })
    }
    const reusable = pool.find((item) => {
      if (!['available', 'merged', 'rejected'].includes(item.state) || canonical(item.folder) !== item.folder)
        return false
      try {
        if (this.repositories.run(item.folder, 'branch', '--show-current') !== item.branch) return false
        const head = this.repositories.run(item.folder, 'rev-parse', 'HEAD')
        if (item.state === 'available' && head !== item.base) return false
        if (item.state === 'merged' && this.repositories.run(root, 'merge-base', head, base) !== head) return false
        return !this.repositories.run(item.folder, 'status', '--porcelain', '--ignored')
      } catch {
        return false
      }
    })
    if (!reusable && pool.filter((item) => item.state === 'active').length >= 4)
      throw new Rejected('workspace.poolBusy')
    const dir = reusable
      ? this.repositories.run(reusable.folder, 'rev-parse', '--show-toplevel')
      : join(this.home.worktrees, id)
    if (!within(this.home.worktrees, dir) || canonical(dir) !== dir) throw new Rejected('workspace.invalidPool')
    if (reusable) {
      this.repositories.run(dir, 'switch', '-c', branch, base)
      this.leases.delete(reusable.id)
    } else {
      mkdirSync(dir, { mode: 0o700 })
      this.repositories.run(root, 'worktree', 'add', '--no-checkout', '-b', branch, dir, base)
    }
    const info = join(root, '.git', 'worktrees', dir.split('/').at(-1)!, 'info')
    if (canonical(info) !== info) throw new Rejected('workspace.unsafePath')
    const patterns = join(info, 'sparse-checkout')
    if (existsSync(patterns)) rmSync(patterns)
    if (sub) {
      const literal = sub.replace(/[\\*?\[\]]/g, '\\$&')
      if (/[\n\r]/.test(literal)) throw new Rejected('workspace.unsafePath')
      mkdirSync(info, { recursive: true })
      writeFileSync(patterns, '/' + literal + '/\n', { flag: 'wx' })
    }
    this.repositories.run(dir, 'read-tree', '-mu', 'HEAD')
    const folder = join(dir, sub)
    if (canonical(folder) !== folder) throw new Rejected('workspace.unsafePath')
    mkdirSync(folder, { recursive: true })
    return this.save({
      id,
      taskId,
      agentId: agent.id,
      folder,
      source: agent.folder,
      root,
      base,
      branch,
      state: 'active',
    })
  }

  map(agent: Agent, taskId: string, path: string, write: boolean) {
    if (write && path.split('/').includes('.git')) throw new Rejected('workspace.unsafePath')
    if (!within(agent.folder, path) || !this.repositories.root(agent.folder)) return path
    const lease =
      this.active(taskId) ??
      (write
        ? this.acquire(agent, taskId)
        : this.list().find(
            (item) => item.agentId === agent.id && item.source === agent.folder && item.state === 'pending',
          ))
    if (!lease) return path
    const target = canonical(join(lease.folder, relative(agent.folder, path)))
    if (!within(lease.folder, target)) throw new Rejected('workspace.unsafePath')
    return target
  }

  async external<T>(agent: Agent, taskId: string, original: string, run: (folder: string) => Promise<T>) {
    const folder = this.map(agent, taskId, original, true)
    const finish = await this.beginWrite(agent, taskId, folder)
    try {
      return await run(folder)
    } finally {
      await finish()
    }
  }

  nativeCodexWrites(agent: Agent) {
    return (
      (agent.mode === 'folder' || agent.mode === 'full') &&
      this.core.permissions.policy.rules.length === 0 &&
      !!this.repositories.root(agent.folder)
    )
  }

  async beginWrite(agent: Agent, taskId: string, folder: string) {
    const release = await this.checkpoints.acquire(folder)
    const capture = new Capture(this.home, this.core.permissions, agent, folder, this.snapshots)
    try {
      await capture.begin()
    } catch (error) {
      release()
      throw error
    }
    return async () => {
      try {
        for await (const change of capture.changes()) this.checkpoints.capture(agent.id, taskId, change)
      } finally {
        release()
      }
    }
  }

  finish(taskId: string) {
    const lease = this.active(taskId)
    if (lease) {
      try {
        this.release(lease.id)
      } catch (error) {
        this.save({ ...lease, state: 'rejected' })
        throw error
      }
    }
  }

  release(id: string) {
    const lease = this.leases.get(id)
    if (!lease || !['active', 'pending', 'rejected'].includes(lease.state)) throw new Rejected('workspace.inactive')
    const folder = lease.folder
    if (this.repositories.run(folder, 'branch', '--show-current') !== lease.branch)
      throw new Rejected('workspace.branchChanged')
    if (this.repositories.run(folder, 'status', '--porcelain')) {
      this.repositories.run(folder, 'add', '-A', '--', '.')
      if (this.repositories.run(folder, 'diff', '--cached', '--name-only'))
        this.repositories.run(folder, 'commit', '-m', 'Record task changes')
    }
    const state = this.repositories.run(folder, 'rev-parse', 'HEAD') === lease.base ? 'available' : 'pending'
    return this.save({ ...lease, state })
  }

  async merge(id: string, signal: AbortSignal) {
    const lease = this.leases.get(id)
    if (lease?.state !== 'pending') throw new Rejected('workspace.notPending')
    const { root, branch, agentId, base } = lease
    const head = this.repositories.run(root, 'rev-parse', branch)
    const target = this.repositories.run(root, 'branch', '--show-current')
    const current = this.repositories.run(root, 'rev-parse', 'HEAD')
    if (
      !target ||
      this.repositories.run(root, 'status', '--porcelain') ||
      this.repositories.run(lease.folder, 'status', '--porcelain') ||
      this.repositories.run(root, 'merge-base', current, base) !== base ||
      this.repositories.run(root, 'merge-base', head, base) !== base
    ) {
      throw new Rejected('workspace.mergeConflict')
    }
    const approved = await this.core.approvals.ask(
      { agentId, action: 'write', target: root },
      signal,
      notice('workspace.merge', { branch, target, head, root, current }),
    )
    if (
      this.leases.get(id) !== lease ||
      this.repositories.run(lease.folder, 'status', '--porcelain') ||
      this.repositories.run(root, 'branch', '--show-current') !== target ||
      this.repositories.run(root, 'rev-parse', 'HEAD') !== current ||
      this.repositories.run(root, 'status', '--porcelain') ||
      this.repositories.run(root, 'rev-parse', branch) !== head
    ) {
      throw new Rejected('workspace.mergeConflict')
    }
    if (!approved) {
      this.save({ ...lease, state: 'rejected' })
      return false
    }
    try {
      let revision = head
      if (current !== base) {
        const tree = this.repositories.run(root, 'merge-tree', '--write-tree', current, head)
        revision = this.repositories.run(
          root,
          'commit-tree',
          tree,
          '-p',
          current,
          '-p',
          head,
          '-m',
          'Merge approved task',
        )
      }
      this.repositories.run(root, 'merge', '--ff-only', '--no-overwrite-ignore', revision)
    } catch {
      throw new Rejected('workspace.mergeConflict')
    }
    this.save({ ...lease, state: 'merged' })
    return true
  }

  async dependencies(id: string, signal: AbortSignal) {
    const lease = this.leases.get(id)
    if (lease?.state !== 'active') throw new Rejected('workspace.inactive')
    const { folder, agentId } = lease
    const target = 'pnpm install --offline --frozen-lockfile --ignore-scripts'
    const approved = await this.core.approvals.ask({ agentId, action: 'execute', target, cwd: folder }, signal)
    if (!approved || this.leases.get(id) !== lease) return false
    const path = executable('pnpm')
    if (!path) throw new Rejected('providers.npmMissing')
    const agent = this.core.permissions.agent(agentId)
    const args = await this.sandbox.command(agent, folder)
    args.pop()
    workerFiles(args, path, 'pnpm')
    const store = join(homedir(), '.local/share/pnpm/store')
    for (const cache of [store, join(homedir(), '.cache/node/corepack'), join(homedir(), '.local/share/pnpm/.tools')]) {
      if (existsSync(cache)) args.push('--ro-bind', cache, cache)
    }
    await this.checkpoints.exclusive(folder, async () => {
      if (this.leases.get(id) !== lease) throw new Rejected('workspace.inactive')
      await promisify(execFile)(
        bwrap,
        [
          ...args,
          '--',
          path,
          'install',
          '--offline',
          '--frozen-lockfile',
          '--ignore-scripts',
          '--ignore-pnpmfile',
          '--store-dir',
          store,
          '--package-import-method=clone-or-copy',
        ],
        {
          signal,
          timeout: 120000,
          killSignal: 'SIGKILL',
          env: { PATH: systemPath, CI: 'true', COREPACK_ENABLE_NETWORK: '0' },
        },
      )
    })
    this.events.publish({ type: 'workspace.prepared', agentId, payload: { id } })
    return true
  }

  write(agent: Agent, path: string, content: string) {
    const target = canonical(resolve(agent.folder, path))
    if (
      target.split('/').includes('.git') ||
      this.core.permissions.check({ agentId: agent.id, action: 'write', target }) === 'deny'
    )
      throw new Rejected('permissions.denied')
    return this.checkpoints.exclusive(dirname(target), async () =>
      this.checkpoints.write(agent.id, 'manual', target, content),
    )
  }
}
