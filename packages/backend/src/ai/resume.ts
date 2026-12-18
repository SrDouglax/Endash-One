import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import type { Home } from '../home.js'

const saved = z.object({ agents: z.array(z.string()) })

export class ResumeList {
  static readonly FLAG = 'ENDASH_RESUME_AGENTS'
  private readonly path: string

  constructor(home: Home) {
    this.path = join(home.state, 'resume.json')
  }

  save(agents: string[]) {
    if (agents.length) writeFileSync(this.path, JSON.stringify({ agents }), { mode: 0o600 })
    else this.clear()
  }

  take(): string[] {
    try {
      const parsed = saved.safeParse(JSON.parse(readFileSync(this.path, 'utf8')))
      return parsed.success ? parsed.data.agents : []
    } catch {
      return []
    } finally {
      this.clear()
    }
  }

  private clear() {
    rmSync(this.path, { force: true })
  }
}
