import { execFile } from 'node:child_process'
import type { PlanWindow } from '@endash/protocol'
import { z } from 'zod'
import type { Invocation } from '../ai/contracts.js'
import { Rejected } from '../ai/errors.js'
import { base, bwrap, systemPath } from '../core/sandbox.js'
import { acp } from './acp.js'
import type { HarnessWorker } from './worker.js'
import { model } from './setup/models.js'

const bucket = z.object({
  id: z.string().min(1).max(512),
  window: z.string().optional(),
  remaining_fraction: z.number().min(0).max(1),
  reset_time: z.iso.datetime({ offset: true }).nullish(),
})
const quota = z.object({
  command: z.object({
    name: z.literal('usage'),
    data: z.object({ groups: z.array(z.object({ buckets: z.array(z.unknown()) })) }),
  }),
})

export class Antigravity {
  constructor(private readonly worker: HarnessWorker) {}

  private command(worker: HarnessWorker, args: string[], signal: AbortSignal) {
    return new Promise<{ code: number; output: string }>((resolve, reject) => {
      execFile(
        bwrap,
        worker.command(args),
        {
          env: { PATH: systemPath },
          encoding: 'utf8',
          timeout: 20000,
          killSignal: 'SIGKILL',
          signal,
          maxBuffer: 2 * 1024 * 1024,
        },
        (error, stdout, stderr) => {
          if (error && (typeof error.code !== 'number' || /^bwrap:/m.test(stderr)))
            return reject(new Rejected('providers.probeFailed'))
          resolve({ code: Number(error?.code ?? 0), output: stdout })
        },
      )
    })
  }

  private async windows(worker: HarnessWorker, signal: AbortSignal): Promise<PlanWindow[]> {
    try {
      const { code, output } = await this.command(worker, ['usage', '--json'], signal)
      if (code) return []
      const groups = quota.parse(JSON.parse(output)).command.data.groups
      const rows = new Map<string, PlanWindow>()
      for (const group of groups)
        for (const entry of group.buckets) {
          const item = bucket.safeParse(entry).data
          if (!item) continue
          rows.set(item.id, {
            id: item.id,
            percent: Number(((1 - item.remaining_fraction) * 100).toPrecision(14)),
            minutes: item.window === '5h' ? 300 : item.window === 'weekly' ? 10080 : null,
            resetAt: item.reset_time ?? null,
          })
        }
      return [...rows.values()]
    } catch {
      signal.throwIfAborted()
      return []
    }
  }

  async discover(id: string, signal: AbortSignal) {
    const help = await this.command(this.worker, ['acp', '--help'], signal)
    if (help.code) throw new Rejected('providers.needsUpdate')
    const worker = this.worker
    const status = await this.command(worker, ['login', '--status'], signal)
    if (status.code === 1) return { loggedIn: false, models: [], windows: [] }
    if (status.code) throw new Rejected('providers.statusUnknown')
    const { output, code } = await this.command(worker, ['models'], signal)
    const models = output.split(/\r?\n/).flatMap((line) => {
      const [key, label] = line.trim().split('\t')
      return key && label && !/\s/.test(key) ? [model(id, key, label)] : []
    })
    if (code || !models.length) throw new Rejected('models.unreachable')
    return { loggedIn: true, models, windows: await this.windows(worker, signal) }
  }

  async run(ctx: Invocation, prompt: string, connection: { url: string; token: string }) {
    const read = async (baseline: boolean) => {
      const worker = this.worker.isolated(base(true))
      const rows = await this.windows(worker, ctx.signal)
      if (rows.length) ctx.reportWindows?.(rows, baseline)
    }
    await read(true)
    await ctx.wait()
    try {
      return await acp(
        ctx,
        prompt,
        this.worker,
        ['acp', '--sandbox', '--disable-telemetry', '--include-default-customizations=false'],
        connection,
      )
    } finally {
      if (!ctx.signal.aborted) await read(false)
    }
  }
}
