import { lstat } from 'node:fs/promises'
import { signature, type Stamps } from './channel.js'
import { cleanup } from './cleanup.js'
import { fork, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import type { ImportProgress } from '@endash/protocol'
import type { EventBus } from '../events.js'
import type { Archive } from '../memory/source.js'
import { Rejected } from '../ai/errors.js'
import type { Request, Preview, Report, Update } from './channel.js'

type Outcome = Exclude<Update, { type: 'batch' } | { type: 'error' }>
class Job {
  readonly progress: ImportProgress
  readonly done: Promise<Outcome>
  private readonly child: ChildProcess
  private timer?: NodeJS.Timeout
  private error?: string
  private result?: Outcome
  private last = 0

  constructor(
    request: Request,
    private readonly events: EventBus,
    private readonly archive: Archive,
  ) {
    this.progress = {
      operation: randomUUID(),
      source: request.input.source,
      agentId: request.input.agentId,
      action: request.action,
      phase: 'started',
      processed: 0,
      imported: 0,
      skipped: 0,
    }
    this.child = fork(new URL('./worker.js', import.meta.url), [], {
      env: { ELECTRON_RUN_AS_NODE: '1', HOME: request.home, PATH: '/usr/bin:/bin' },
      execArgv: ['--max-old-space-size=256'],
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    })
    this.done = new Promise((resolve, reject) => {
      this.child.on('error', () => this.fail('import.failed'))
      this.child.on('message', (message: Update) => {
        try {
          this.receive(message)
        } catch {
          this.fail('import.failed')
        }
      })
      this.child.once('close', () => {
        clearTimeout(this.timer)
        if (this.error || !this.result) {
          this.publish(
            this.error === 'import.cancelled'
              ? 'cancelled'
              : this.error === 'import.previewTimeout'
                ? 'timeout'
                : 'failed',
          )
          reject(new Rejected(this.error ?? 'import.failed'))
        } else {
          this.publish('completed')
          resolve(this.result)
        }
      })
    })
    this.publish('started')
    if (request.action !== 'run') this.timer = setTimeout(() => this.fail('import.previewTimeout'), 5000)
    this.child.send(request)
  }

  private publish(phase: ImportProgress['phase']) {
    this.progress.phase = phase
    this.events.publish({ type: 'import.progress', payload: { ...this.progress } })
    this.last = Date.now()
  }

  private receive(message: Update) {
    if (message.type === 'batch') {
      const { changes, processed, imported, skipped } = message
      if (changes.length) this.archive.imported(changes)
      Object.assign(this.progress, { processed, imported, skipped })
      if (!this.error && (this.progress.phase === 'started' || Date.now() - this.last >= 250)) this.publish('running')
      setImmediate(() => {
        if (this.child.connected) this.child.send(this.error ? 'stop' : 'continue')
      })
    } else if (message.type === 'error') {
      this.error ??= message.key
    } else {
      this.result = message
      if (message.type === 'preview') {
        this.progress.processed = message.total
        this.progress.skipped = message.result?.skipped ?? 0
      }
      if (message.type === 'mcp') this.progress.processed = message.result.length
    }
  }

  private fail(key: string) {
    this.error ??= key
    this.child.kill('SIGKILL')
  }

  cancel() {
    if (this.error || this.result) return
    this.error = 'import.cancelled'
    if (this.progress.action !== 'run') this.fail(this.error)
    else this.timer = setTimeout(() => this.fail('import.cancelled'), 2000)
  }
}

export class ImportJobs {
  private readonly jobs = new Map<string, Job>()
  private readonly previews = new Map<string, Promise<Preview>>()
  private readonly cache = new Map<string, { fingerprint: string; stamps?: Stamps; result: Preview }>()
  private closing = false
  constructor(
    private readonly events: EventBus,
    private readonly archive: Archive,
  ) {
    void cleanup().catch(() => {})
  }

  get running() {
    return this.active().some((j) => j.action === 'run')
  }

  active() {
    return [...this.jobs.values()].map((j) => ({ ...j.progress }))
  }

  cancel(operation: string) {
    const job = this.jobs.get(operation)
    if (!job) throw new Rejected('import.unknownOperation')
    job.cancel()
  }

  private launch(request: Request) {
    if (this.closing || this.jobs.size >= 4) throw new Rejected('import.busy')
    const job = new Job(request, this.events, this.archive)
    this.jobs.set(job.progress.operation, job)
    return job.done.finally(() => this.jobs.delete(job.progress.operation))
  }

  preview(request: Request): Promise<Preview> {
    const { source, agentId, offset = 0 } = request.input
    const key = JSON.stringify([source, agentId, request.project, offset])
    const pending = this.previews.get(key)
    if (pending) return pending
    const task = this.lookup(key, request).finally(() => this.previews.delete(key))
    this.previews.set(key, task)
    return task
  }

  private async lookup(key: string, request: Request) {
    const cached = this.cache.get(key)
    if (cached?.stamps) {
      const same = await Promise.all(
        cached.stamps.map(async ([path, previous]) => {
          try {
            return signature(await lstat(path, { bigint: true })) === previous
          } catch (error) {
            return (error as NodeJS.ErrnoException).code === 'ENOENT' && previous === null
          }
        }),
      )
      if (same.every(Boolean)) return cached.result
    }
    return this.launch({ ...request, fingerprint: cached?.fingerprint }).then((response) => {
      if (response.type !== 'preview') throw new Rejected('import.failed')
      const result = response.result ?? cached?.result
      if (!result) throw new Rejected('import.failed')
      if (!result.skipped) {
        if (this.cache.size >= 32) this.cache.delete(this.cache.keys().next().value!)
        this.cache.set(key, { fingerprint: response.fingerprint, stamps: response.stamps, result })
      }
      return result
    })
  }

  async configurations(request: Request) {
    const response = await this.launch(request)
    if (response.type !== 'mcp') throw new Rejected('import.failed')
    return response.result
  }

  async run(request: Request): Promise<Report> {
    if (this.running) throw new Rejected('import.busy')
    const response = await this.launch(request)
    if (response.type !== 'done') throw new Rejected('import.failed')
    this.events.publish({ type: 'import.completed', payload: response.report })
    return response.report
  }

  async close() {
    this.closing = true
    const jobs = [...this.jobs.values()]
    for (const job of jobs) job.cancel()
    await Promise.allSettled(jobs.map((j) => j.done))
    this.cache.clear()
  }
}
