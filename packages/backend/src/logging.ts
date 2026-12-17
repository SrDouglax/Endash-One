import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Home } from './home.js'

type Fields = Record<string, string | number>

export interface Logger {
  info(message: string, fields?: Fields): void
  error(message: string): void
}

export class FileLogger implements Logger {
  private readonly path: string

  constructor(home: Home) {
    this.path = join(home.logs, 'backend.jsonl')
  }

  info(message: string, fields?: Fields) {
    this.write('info', message, fields)
  }

  error(message: string) {
    this.write('error', message)
  }

  private write(level: string, message: string, fields?: Fields) {
    const record = { timestamp: new Date().toISOString(), level, message, ...fields }
    appendFileSync(this.path, JSON.stringify(record) + '\n', { mode: 0o600 })
  }
}
