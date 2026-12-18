import type { Query, SDKRateLimitInfo, SDKUsageReport } from '@anthropic-ai/claude-agent-sdk'
import type { PlanWindow } from '@endash/protocol'
import { z } from 'zod'

const windowSchema = z.object({
  usedPercent: z.number().min(0),
  windowDurationMins: z.int().positive().nullish(),
  resetsAt: z.number().nullish(),
})
const bucket = z.object({
  limitId: z.string().nullish(),
  primary: windowSchema.nullish(),
  secondary: windowSchema.nullish(),
})
const limits = z.object({ rateLimits: bucket.nullish(), rateLimitsByLimitId: z.record(z.string(), bucket).nullish() })
function iso(seconds?: number | null) {
  if (seconds == null) return null
  const date = new Date(seconds * 1000)
  return Number.isFinite(date.getTime()) ? date.toISOString() : null
}

export function codexWindows(raw: unknown): PlanWindow[] {
  const parsed = limits.safeParse(raw)
  if (!parsed.success) return []
  const { rateLimits, rateLimitsByLimitId } = parsed.data
  const buckets = new Map(Object.entries(rateLimitsByLimitId ?? {}))
  if (rateLimits && !buckets.has(rateLimits.limitId ?? 'codex')) buckets.set(rateLimits.limitId ?? 'codex', rateLimits)
  const rows: PlanWindow[] = []
  for (const [key, b] of buckets)
    for (const slot of ['primary', 'secondary'] as const) {
      const value = b[slot]
      if (value)
        rows.push({
          id: key === 'codex' ? slot : key + '.' + slot,
          percent: value.usedPercent,
          minutes: value.windowDurationMins ?? null,
          resetAt: iso(value.resetsAt),
        })
    }
  return rows
}

function duration(id: string) {
  return id === 'five_hour' ? 300 : id.startsWith('seven_day') ? 10080 : null
}

export function claudeEvent(info: SDKRateLimitInfo): PlanWindow[] {
  const { rateLimitType: id, utilization, resetsAt } = info
  if (!id || id === 'overage' || utilization === undefined) return []
  return [{ id, percent: Number((utilization * 100).toPrecision(14)), minutes: duration(id), resetAt: iso(resetsAt) }]
}

export function claudeReport(report: SDKUsageReport): PlanWindow[] {
  return (report.rate_limits?.limits ?? []).map((row) => {
    const scope = row.scope?.model?.display_name ?? row.scope?.surface?.display_name
    const id =
      row.kind === 'session'
        ? 'five_hour'
        : row.kind === 'weekly_all'
          ? 'seven_day'
          : row.kind === 'weekly_scoped' && scope
            ? 'seven_day_' + scope.toLowerCase()
            : row.kind
    return { id, percent: row.percent, minutes: duration(id), resetAt: row.resets_at }
  })
}

export async function claudeWindows(channel: Query): Promise<PlanWindow[]> {
  let timeout: NodeJS.Timeout | undefined
  try {
    const result = await Promise.race([
      channel.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true }),
      new Promise<null>((resolve) => {
        timeout = setTimeout(() => resolve(null), 4000)
      }),
    ])
    const data = result?.rate_limits
    if (!data) return []
    const rows: PlanWindow[] = []
    for (const [id, row] of Object.entries(data)) {
      if (row && 'resets_at' in row && row.utilization !== null)
        rows.push({ id, percent: row.utilization, minutes: duration(id), resetAt: row.resets_at })
    }
    for (const row of data.model_scoped ?? []) {
      const id = 'seven_day_' + row.display_name.toLowerCase()
      if (row.utilization !== null && !rows.some((w) => w.id === id))
        rows.push({ id, percent: row.utilization, minutes: duration(id), resetAt: row.resets_at })
    }
    return rows
  } catch {
    return []
  } finally {
    clearTimeout(timeout)
  }
}

export class CodexRateRead {
  readonly id = 99999
  private timer?: NodeJS.Timeout
  constructor(
    private readonly send: (packet: object) => unknown,
    private readonly proceed: () => void,
  ) {}
  get pending() {
    return !!this.timer
  }
  start() {
    this.timer = setTimeout(() => this.finish(), 4000)
    this.send({ id: this.id, method: 'account/rateLimits/read' })
  }
  finish() {
    if (!this.pending) return
    this.close()
    this.proceed()
  }
  close() {
    clearTimeout(this.timer)
    this.timer = undefined
  }
}
