import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

export interface Home {
  readonly app: string
  readonly memory: string
  readonly state: string
  readonly worktrees: string
  readonly checkpoints: string
  readonly logs: string
}

export class LocalHome implements Home {
  readonly app: string
  readonly memory: string
  readonly state: string
  readonly worktrees: string
  readonly checkpoints: string
  readonly logs: string

  constructor(root = resolve(process.env.ENDASH_HOME || join(homedir(), '.endash'))) {
    this.app = join(root, 'app')
    this.memory = join(root, 'memory')
    this.state = join(root, 'state')
    this.worktrees = join(root, 'worktrees')
    this.checkpoints = join(root, 'checkpoints')
    this.logs = join(root, 'logs')
    for (const dir of Object.values(this)) mkdirSync(dir, { recursive: true, mode: 0o700 })
    for (const dir of ['plugins', 'themes', 'skills', 'overrides']) {
      const path = join(this.app, dir)
      mkdirSync(path, { recursive: true, mode: 0o700 })
    }
  }
}
