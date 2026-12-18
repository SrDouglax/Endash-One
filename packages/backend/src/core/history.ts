import { Rejected } from '../ai/errors.js'
import { gitEnv, gitOptions } from '../workspace/git.js'
import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Change } from '@endash/protocol'
import type { EventBus } from '../events.js'
import type { Home } from '../home.js'

export interface ChangeHistory {
  list(): Change[]
  snapshot(path: string): void
  commit(description: string, path?: string): Change
  rollback(revision: string): Change
}

type Migrate = (finish: () => void) => void

export class GitHistory implements ChangeHistory {
  private readonly env: NodeJS.ProcessEnv

  constructor(
    private readonly home: Home,
    private readonly events: EventBus,
    private readonly migrate: Migrate,
  ) {
    const dir = join(home.app, '.git')
    if (existsSync(dir) && !lstatSync(dir).isDirectory()) throw new Rejected('history.invalidRepository')
    this.env = {
      ...gitEnv,
      GIT_DIR: dir,
      GIT_WORK_TREE: home.app,
    }
    if (!existsSync(dir)) this.git('init', '--quiet')
    if (!this.git('rev-list', '--all', '--max-count=1')) {
      this.git('add', '-A', '--', '.')
      this.git('commit', '--quiet', '--allow-empty', '-m', 'Initialize user layer')
      events.publish({ type: 'history.committed', payload: this.latest() })
    }
  }

  private git(...args: string[]) {
    const config = join(this.home.app, '.git/config')
    if (existsSync(config)) {
      if (
        !lstatSync(config).isFile() ||
        readFileSync(config, 'utf8')
          .split('\n')
          .some(
            (line) =>
              !/^\s*(?:\[core\]|(?:repositoryformatversion|filemode|bare|logallrefupdates|ignorecase|precomposeunicode)\s*=\s*(?:true|false|0))?\s*$/i.test(
                line,
              ),
          )
      ) {
        throw new Rejected('history.invalidRepository')
      }
    }
    return execFileSync('/usr/bin/git', [...gitOptions, ...args], {
      cwd: this.home.app,
      env: this.env,
      encoding: 'utf8',
      stdio: 'pipe',
    }).trimEnd()
  }

  private entries(...options: string[]): Change[] {
    const fields = this.git('log', '-z', '--format=%H%x00%cI%x00%s', ...options).split('\0')
    const changes: Change[] = []
    for (let i = 0; i + 2 < fields.length; i += 3) {
      changes.push({ revision: fields[i]!, timestamp: fields[i + 1]!, description: fields[i + 2]! })
    }
    return changes
  }

  private latest() {
    return this.entries('-1')[0]!
  }

  list() {
    return this.entries()
  }

  snapshot(path: string) {
    if (this.git('status', '--porcelain', '--', path)) this.commit('Save ' + path, path)
  }

  commit(description: string, path = '.') {
    this.git('add', '-A', '--', path)
    this.git('commit', '--quiet', '-m', description, '--', path)
    const change = this.latest()
    this.events.publish({ type: 'history.committed', payload: change })
    return change
  }

  rollback(revision: string) {
    if (!this.list().some((change) => change.revision === revision)) throw new Rejected('history.unknownRevision')
    if (this.git('status', '--porcelain', '--ignored')) throw new Rejected('history.pendingChanges')
    const previous = this.latest().revision
    try {
      this.restore(revision)
      this.migrate(() => this.git('commit', '--quiet', '--allow-empty', '-m', 'Restore ' + revision))
    } catch (error) {
      this.restore(previous)
      throw error
    }
    const change = this.latest()
    this.events.publish({ type: 'history.rolled-back', payload: { ...change, target: revision } })
    return change
  }

  private restore(revision: string) {
    this.git('restore', '--source', revision, '--staged', '--worktree', '--', '.')
    for (const folder of ['plugins', 'themes', 'skills', 'overrides']) {
      mkdirSync(join(this.home.app, folder), { recursive: true })
    }
  }
}
