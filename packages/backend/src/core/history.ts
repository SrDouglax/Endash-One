import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync } from 'node:fs'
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

  constructor(private readonly home: Home, private readonly events: EventBus, private readonly migrate: Migrate) {
    const dir = join(home.app, '.git')
    if (existsSync(dir) && !lstatSync(dir).isDirectory()) throw new Error('Invalid user layer repository')
    this.env = {
      GIT_LITERAL_PATHSPECS: '1', PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_AUTHOR_NAME: 'Endash One', GIT_AUTHOR_EMAIL: 'app@endash.local',
      GIT_COMMITTER_NAME: 'Endash One', GIT_COMMITTER_EMAIL: 'app@endash.local',
      GIT_DIR: dir, GIT_WORK_TREE: home.app,
    }
    if (!existsSync(dir)) this.git('init', '--quiet')
    if (!this.git('rev-list', '--all', '--max-count=1')) {
      this.git('add', '-A', '--', '.')
      this.git('commit', '--quiet', '--allow-empty', '-m', 'Initialize user layer')
      events.publish({ type: 'history.committed', payload: this.latest() })
    }
  }

  private git(...args: string[]) {
    return execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', ...args], {
      cwd: this.home.app, env: this.env, encoding: 'utf8', stdio: 'pipe',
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
    if (!this.list().some(change => change.revision === revision)) throw new Error('Unknown revision')
    if (this.git('status', '--porcelain', '--ignored')) throw new Error('Commit pending changes first')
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
