import { execFileSync } from 'node:child_process'
import { existsSync, writeFileSync, lstatSync, readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { within } from '../ai/graph.js'
import { Rejected } from '../ai/errors.js'
import { canonical, source } from '../core/permissions.js'
import { base, bwrap, systemPath } from '../core/sandbox.js'
import type { Home } from '../home.js'

export const gitOptions = [
  'core.hooksPath=/dev/null',
  'core.fsmonitor=false',
  'core.attributesFile=/dev/null',
  'commit.gpgSign=false',
  'tag.gpgSign=false',
  'gc.auto=0',
  'maintenance.auto=false',
  'protocol.allow=never',
  'core.pager=cat',
  'submodule.recurse=false',
].flatMap((option) => ['-c', option])

export const gitEnv = {
  PATH: systemPath,
  HOME: '/tmp',
  GIT_LITERAL_PATHSPECS: '1',
  GIT_TERMINAL_PROMPT: '0',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_ATTR_NOSYSTEM: '1',
  GIT_NO_REPLACE_OBJECTS: '1',
  GIT_AUTHOR_NAME: 'Endash One',
  GIT_AUTHOR_EMAIL: 'app@endash.local',
  GIT_COMMITTER_NAME: 'Endash One',
  GIT_COMMITTER_EMAIL: 'app@endash.local',
}

export class Repository {
  private readonly pinned = new Map<string, string | undefined>()

  private readonly empty: string

  constructor(private readonly home: Home) {
    this.empty = join(home.state, 'git-empty')
    writeFileSync(this.empty, '', { mode: 0o600 })
  }

  root(folder: string) {
    let root = folder
    while (
      root !== '/' &&
      !existsSync(join(root, '.git', 'HEAD')) &&
      !lstatSync(join(root, '.git'), { throwIfNoEntry: false })?.isFile()
    )
      root = dirname(root)
    const path =
      root === '/' || within(source, root) || within(root, source) || within(dirname(this.home.app), root)
        ? undefined
        : root
    if (path && !lstatSync(join(path, '.git')).isDirectory()) throw new Rejected('workspace.unsafePath')
    if (this.pinned.has(folder) && this.pinned.get(folder) !== path) throw new Rejected('workspace.unsafePath')
    this.pinned.set(folder, path)
    return path
  }

  run = (folder: string, ...args: string[]) => {
    let dir = folder
    while (dir !== '/' && !lstatSync(join(dir, '.git'), { throwIfNoEntry: false })) dir = dirname(dir)
    const git = join(dir, '.git')
    const managed = within(this.home.worktrees, dir)
    let common = git
    let metadata = git
    if (managed) {
      if (!lstatSync(git).isFile()) throw new Rejected('workspace.unsafePath')
      const match = /^gitdir: (.+\/\.git)\/worktrees\/([\w.-]+)\n?$/.exec(readFileSync(git, 'utf8'))
      if (!match || match[2] !== dir.split('/').at(-1)) throw new Rejected('workspace.unsafePath')
      common = match[1]!
      metadata = join(common, 'worktrees', match[2]!)
      if (
        readFileSync(join(metadata, 'commondir'), 'utf8').trim() !== '../..' ||
        readFileSync(join(metadata, 'gitdir'), 'utf8').trim() !== git
      )
        throw new Rejected('workspace.unsafePath')
    }
    const root = dirname(common)
    if (
      dir === '/' ||
      within(root, homedir()) ||
      canonical(folder) !== folder ||
      !lstatSync(common).isDirectory() ||
      realpathSync(metadata) !== metadata ||
      within(root, source) ||
      within(source, root) ||
      within(root, dirname(this.home.app)) ||
      within(dirname(this.home.app), root)
    )
      throw new Rejected('workspace.unsafePath')
    const mounts = base()
    mounts.push('--bind', root, root)
    if (managed) mounts.push('--bind', dir, dir)
    if (args[0] === 'worktree' && args[1] === 'add') {
      const destination = resolve(args.at(-2)!)
      if (dirname(destination) !== this.home.worktrees || canonical(destination) !== destination)
        throw new Rejected('workspace.invalidPool')
      mounts.push('--bind', destination, destination)
    }
    for (const file of [join(common, 'config'), join(common, 'config.worktree'), join(metadata, 'config.worktree')]) {
      if (!lstatSync(file, { throwIfNoEntry: false })) continue
      if (!lstatSync(file).isFile()) throw new Rejected('workspace.unsafePath')
      mounts.push('--ro-bind', this.empty, file)
    }
    const options = [...gitOptions]
    if (managed && existsSync(join(metadata, 'info/sparse-checkout')))
      options.push('-c', 'core.sparseCheckout=true', '-c', 'core.sparseCheckoutCone=false')
    try {
      return execFileSync(bwrap, [...mounts, '--chdir', folder, '--', '/usr/bin/git', ...options, ...args], {
        encoding: 'utf8',
        stdio: 'pipe',
        env: gitEnv,
        timeout: 30000,
        killSignal: 'SIGKILL',
      }).trimEnd()
    } catch {
      throw new Rejected('workspace.gitFailed')
    }
  }
}
