import { spawnSync } from 'node:child_process'
import { existsSync, lstatSync, readdirSync, realpathSync } from 'node:fs'
import { readdir, lstat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join, relative, resolve } from 'node:path'
import type { Agent } from '@endash/protocol'
import { Rejected } from '../ai/errors.js'
import { within } from '../ai/graph.js'
import type { Home } from '../home.js'
import { canonical, persistence, source, type PermissionEngine } from './permissions.js'

export const bwrap = '/usr/bin/bwrap'
export const systemPath = '/usr/local/bin:/usr/bin:/bin'
const user = homedir()
const denied = () => new Rejected('permissions.protectedFolder')

export function base(network = false, full = false) {
  const args = ['--unshare-all', '--die-with-parent', '--new-session', '--cap-drop', 'ALL']
  if (full)
    args.push('--bind', '/', '/', '--tmpfs', '/run', '--remount-ro', '/run', '--tmpfs', '/sys', '--remount-ro', '/sys')
  else
    args.push(
      '--ro-bind',
      '/usr',
      '/usr',
      '--symlink',
      'usr/bin',
      '/bin',
      '--symlink',
      'usr/lib',
      '/lib',
      '--symlink',
      'usr/lib64',
      '/lib64',
      '--tmpfs',
      '/tmp',
    )
  args.push('--dev', '/dev', '--proc', '/proc', '--dir', '/dev/shm')
  if (network) {
    args.push('--share-net')
    if (!full)
      for (const path of ['/etc/resolv.conf', '/etc/hosts', '/etc/nsswitch.conf', '/etc/ssl/certs']) {
        if (existsSync(path)) args.push('--ro-bind', path, path)
      }
  }
  return args
}

export function mask(args: string[], path: string) {
  const info = lstatSync(path, { throwIfNoEntry: false })
  if (!info || info.isSymbolicLink()) return
  if (info.isDirectory()) args.push('--tmpfs', path, '--remount-ro', path)
  else args.push('--ro-bind', '/dev/null', path)
}

type Options = {
  full?: boolean
  network?: boolean
  readOnly?: boolean
  worker?: string
  harness?: boolean
}

export class Sandbox {
  private readonly directories = new Map<
    string,
    { stamp: bigint; children: string[]; hidden: string[]; links: string[] }
  >()
  readonly available = spawnSync(bwrap, [...base(), '--', '/usr/bin/true'], { timeout: 3000 }).status === 0

  constructor(
    private readonly home: Home,
    private readonly permissions: PermissionEngine,
  ) {}

  private async scan(folder: string, names: Set<string>, blocked: Set<string>, args: string[]) {
    const links: string[] = []
    const visit = async (path: string): Promise<void> => {
      if (blocked.has(path)) return
      const stat = await lstat(path, { bigint: true })
      if (!stat.isDirectory()) return
      const key = JSON.stringify([path, ...names])
      let entry = this.directories.get(key)
      if (!entry || entry.stamp !== stat.mtimeNs) {
        entry = { stamp: stat.mtimeNs, children: [], hidden: [], links: [] }
        const rows = await readdir(path, { withFileTypes: true })
        for (const row of rows) {
          if (row.isSymbolicLink()) continue
          const file = join(path, row.name)
          if (row.name === '.git' || [...names].some((name) => row.name === name || row.name.startsWith(name + '.'))) {
            entry.hidden.push(file)
          } else if (row.isDirectory()) entry.children.push(file)
          else if (!row.isFile()) entry.hidden.push(file)
          else if ((await lstat(file)).nlink > 1) entry.links.push(file)
        }
        if (this.directories.size >= 8192) this.directories.clear()
        this.directories.set(key, entry)
      }
      links.push(...entry.links)
      for (const file of entry.hidden) {
        if (basename(file) === '.git' && existsSync(file)) args.push('--ro-bind', file, file)
        else blocked.add(file)
      }
      for (const child of entry.children) {
        if (blocked.has(child)) continue
        if (basename(child) === 'node_modules') args.push('--ro-bind', child, child)
        else await visit(child)
      }
    }
    await visit(folder)
    if (!links.length) return
    const identities = new Set<string>()
    const index = async (file: string): Promise<void> => {
      const info = await lstat(file, { bigint: true }).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw denied()
      })
      if (!info) return
      if (info.isFile() && info.nlink > 1n) identities.add(info.dev + '/' + info.ino)
      if (info.isDirectory()) {
        for (const name of await readdir(file)) await index(join(file, name))
      }
    }
    for (const path of blocked) {
      if (
        ['/run', '/sys', '/proc', '/dev', source].includes(path) ||
        (persistence.includes(path) && !this.permissions.sensitive(path))
      )
        continue
      await index(path)
    }
    for (const file of links) {
      const info = await lstat(file, { bigint: true })
      if (identities.has(info.dev + '/' + info.ino)) blocked.add(file)
      else args.push('--ro-bind', file, file)
    }
  }

  async command(agent: Agent, folder: string, options: Options = {}) {
    if (!this.available) throw new Rejected('shell.sandboxUnavailable')
    const { full, network, worker, readOnly } = options
    const args = base(network || full, full)
    const { blocked, names } = this.permissions.shellMask(agent.id, full)
    if (worker) {
      names.add('.codex')
      names.add('.claude')
      names.add('.gemini')
      names.add('.opencode')
    }
    const managed = within(this.home.worktrees, folder)
    const root = dirname(this.home.app)
    if (managed) {
      for (const path of [...blocked]) {
        if (within(path, agent.folder)) throw denied()
        if (within(agent.folder, path)) blocked.add(join(folder, relative(agent.folder, path)))
      }
    }
    if (canonical(folder) !== folder || [...blocked, ...persistence].some((path) => within(path, folder)))
      throw denied()
    if ((within(folder, user) && folder !== user) || folder === '/tmp' || folder.split('/').includes('.git'))
      throw denied()
    if (
      names.size &&
      folder.split('/').some((part) => [...names].some((name) => part === name || part.startsWith(name + '.')))
    )
      throw denied()
    if (within(root, folder) && !managed && !within(this.home.app, folder)) throw denied()
    if (full) {
      args.push('--ro-bind', user, user)
      for (const entry of readdirSync(user, { withFileTypes: true })) {
        const path = join(user, entry.name)
        if (entry.name.startsWith('.') || !entry.isDirectory() || persistence.includes(path)) continue
        args.push('--bind', path, path)
      }
      if (folder !== user && !within(source, folder) && !within(folder, root) && !within(folder, source))
        args.push('--bind', folder, folder)
      args.push('--ro-bind', source, source, '--ro-bind', root, root, '--bind', this.home.app, this.home.app)
      if (managed) args.push('--bind', folder, folder)
      for (const path of ['/tmp/.X11-unix', '/tmp/.ICE-unix', '/tmp/.XIM-unix']) blocked.add(path)
    } else if (folder !== user || !worker) {
      const ro = readOnly || within(source, folder) || folder === user || within(folder, source)
      args.push(ro ? '--ro-bind' : '--bind', folder, folder)
      if (within(folder, root)) blocked.add(root)
    } else args.push('--dir', user)
    if (!full) for (const path of persistence) blocked.add(path)
    else
      for (const path of persistence) {
        if (existsSync(path) && canonical(path) === path) args.push('--ro-bind', path, path)
      }
    if (folder === user && worker) blocked.clear()
    if (folder !== user) await this.scan(folder, names, blocked, args)
    else if (!worker && !full) {
      for (const entry of readdirSync(user, { withFileTypes: true })) {
        if (entry.name.startsWith('.') || entry.isDirectory()) blocked.add(join(user, entry.name))
      }
    }
    const protectGit = (git: string) => {
      args.push('--ro-bind', git, git)
      if (!lstatSync(git).isDirectory()) return
      for (const file of ['config', 'config.worktree']) {
        const target = join(git, file)
        if (lstatSync(target, { throwIfNoEntry: false })?.isFile())
          args.push('--ro-bind', join(this.home.state, 'git-empty'), target)
      }
      mask(args, join(git, 'hooks'))
    }
    for (let path = folder; path !== '/' && path !== user; path = dirname(path)) {
      const git = join(path, '.git')
      if (
        (existsSync(join(git, 'HEAD')) || lstatSync(git, { throwIfNoEntry: false })?.isFile()) &&
        !lstatSync(git).isSymbolicLink()
      ) {
        protectGit(git)
        break
      }
    }
    if (managed) {
      const git = this.repository(agent.folder)
      if (git) protectGit(git)
    }
    const covered: string[] = []
    for (const path of [...blocked].sort((a, b) => a.length - b.length)) {
      if (['/dev', '/proc', '/sys', '/run'].some((dir) => within(dir, path))) continue
      if ((!full && !within(folder, path)) || covered.some((parent) => within(parent, path))) continue
      if (existsSync(path) && canonical(path) !== path) throw denied()
      mask(args, path)
      covered.push(path)
    }
    if (!worker && !full && folder !== user) {
      const bin = dirname(process.execPath)
      const paths = [process.execPath, join(bin, 'node'), join(bin, 'npm'), join(bin, 'pnpm'), join(bin, 'npx')]
      for (const file of paths) if (existsSync(file) && !within('/usr', file)) mountBinary(args, file)
      args.push('--setenv', 'PATH', bin + ':' + systemPath)
    }
    if (worker) {
      const binary = realpathSync(worker)
      if (this.permissions.protectedPaths.some((path) => within(path, binary))) throw denied()
      if (!options.harness) workerFiles(args, worker, '')
    }
    args.push(
      '--setenv',
      'GIT_DISCOVERY_ACROSS_FILESYSTEM',
      '1',
      '--setenv',
      'GIT_OPTIONAL_LOCKS',
      '0',
      '--setenv',
      'GIT_CONFIG_NOSYSTEM',
      '1',
      '--setenv',
      'GIT_CONFIG_GLOBAL',
      '/dev/null',
    )
    args.push('--chdir', folder, '--')
    return args
  }

  private repository(folder: string) {
    for (let path = folder; path !== '/'; path = dirname(path)) {
      const git = join(path, '.git')
      if (lstatSync(git, { throwIfNoEntry: false })?.isDirectory()) return git
    }
  }
}

function mountBinary(args: string[], file: string) {
  const real = realpathSync(file)
  if (within('/usr', real) && (within('/usr', file) || within('/bin', file))) return
  const modules = real.indexOf('/node_modules/')
  const path = modules >= 0 ? real.slice(0, modules + '/node_modules'.length) : real
  args.push('--ro-bind', path, path)
  if (modules < 0) {
    const folder = dirname(real)
    const name = basename(real) + '-'
    for (const sibling of readdirSync(folder, { withFileTypes: true })) {
      if (sibling.isFile() && sibling.name.startsWith(name)) args.push('--ro-bind', join(folder, sibling.name), join(folder, sibling.name))
    }
  }
  if (real !== file) args.push('--symlink', real, file)
}

export function workerFiles(args: string[], binary: string, provider: string, interpreters = [process.execPath]) {
  for (const file of new Set([binary, ...interpreters])) mountBinary(args, file)
  const path = [...new Set(interpreters.map((file) => dirname(file))), systemPath].join(':')
  args.push('--dir', user, '--setenv', 'HOME', user, '--setenv', 'PATH', path)
  const credentials: Record<string, string[]> = {
    codex: ['.codex/auth.json'],
    claude: ['.claude/.credentials.json', '.claude.json'],
    opencode: ['.local/share/opencode/auth.json'],
  }
  const name = provider.split('.').at(-1)!
  for (const item of credentials[name] ?? []) {
    const path = resolve(user, item)
    if (lstatSync(path, { throwIfNoEntry: false })?.isFile()) args.push('--ro-bind', path, path)
  }
}
