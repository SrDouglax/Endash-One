import { defaultDecisionTimeoutMs, tokenPresets } from '@endash/protocol'
import { randomUUID } from 'node:crypto'
import type { BackendEvent, PlanWindow, ProviderUsage, WindowReading } from '@endash/protocol'
import type { EventBus } from '../events.js'

export const plans = new Set(['claude', 'codex', 'acp', 'opencode', 'antigravity'].map((name) => 'endash.providers.' + name))

export function localDate(timestamp: string) {
  const time = new Date(timestamp)
  return new Date(time.getTime() - time.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

export function budgetDefaults() {
  return {
    revision: 0,
    decisionTimeoutMs: defaultDecisionTimeoutMs,
    usd: { day: null, month: null },
    plans: [],
    presets: { usd: { small: 0.1, medium: 0.5, large: 2 }, percent: { small: 10, medium: 25, large: 50 }, tokens: { ...tokenPresets } },
  }
}

type Money = NonNullable<ProviderUsage['day']>
export class ProviderTotals {
  private readonly windows = new Map<string, WindowReading>()
  private readonly dollars = new Map<string, Money>()
  private turns = 0
  private milliseconds = 0
  private unmeasuredTurns = 0
  constructor(readonly provider: string) {}

  apply(event: Extract<BackendEvent, { type: 'usage.recorded' | 'usage.window' }>) {
    if (event.type === 'usage.window') {
      this.windows.set(event.payload.window.id, event.payload.window)
      return
    }
    const p = event.payload
    this.turns++
    this.milliseconds += p.milliseconds
    if (!p.measured) this.unmeasuredTurns++
    if (plans.has(this.provider)) return
    const day = localDate(event.timestamp)
    for (const period of [day, day.slice(0, 7)]) {
      const total = this.money(period)
      if (p.usd === null) total.unmeasuredTurns++
      else total.usd = (total.usd ?? 0) + p.usd
      total.estimated ||= p.estimated
      this.dollars.set(period, total)
    }
  }

  private money(period: string): Money {
    return this.dollars.get(period) ?? { period, usd: null, estimated: false, unmeasuredTurns: 0 }
  }

  observe(events: EventBus, input: PlanWindow, taskId: string | null, agentId?: string) {
    const now = Date.now()
    if (input.resetAt && Date.parse(input.resetAt) <= now) return null
    const previous = this.windows.get(input.id)
    const reset =
      !previous ||
      previous.percent > input.percent ||
      (previous.resetAt !== null &&
        (Date.parse(previous.resetAt) <= now ||
          (input.resetAt && Date.parse(input.resetAt) !== Date.parse(previous.resetAt)))) ||
      (input.minutes && previous.minutes && input.minutes !== previous.minutes)
    const points = taskId && previous && !reset ? input.percent - previous.percent : null
    const window: WindowReading = {
      ...input,
      minutes: input.minutes ?? previous?.minutes ?? null,
      resetAt: input.resetAt ?? (reset ? null : (previous?.resetAt ?? null)),
      observedAt: new Date(now).toISOString(),
      period: reset ? randomUUID() : previous.period,
    }
    events.publish({ type: 'usage.window', agentId, payload: { provider: this.provider, taskId, window, points } })
    return points
  }

  status(now: string): ProviderUsage {
    const plan = plans.has(this.provider)
    const day = localDate(now)
    return {
      provider: this.provider,
      kind: plan ? 'plan' : 'api',
      turns: this.turns,
      milliseconds: this.milliseconds,
      unmeasuredTurns: this.unmeasuredTurns,
      windows: [...this.windows.values()].filter((w) => !w.resetAt || Date.parse(w.resetAt) > Date.parse(now)),
      day: plan ? null : this.money(day),
      month: plan ? null : this.money(day.slice(0, 7)),
    }
  }
}
