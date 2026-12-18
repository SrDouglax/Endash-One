import { retiredProvider } from '../providers/retired.js'
import { nextRevision } from '../revision.js'
import { planWindow, type Params, type UsageLimits, type UsageMeter, type PlanWindow } from '@endash/protocol'
import { notice, Rejected } from '../ai/errors.js'
import type { EventBus } from '../events.js'
import { ProviderTotals, localDate, plans, budgetDefaults } from './usage.js'

function key(m: UsageMeter) {
  return JSON.stringify([m.provider, m.window, m.period, m.limit])
}

export class UsagePolicy {
  settings: UsageLimits = {
    ...budgetDefaults(),
    prices: {
      'gpt-4.1-mini': { input: 0.4, cached: 0.1, output: 1.6 },
      'gpt-4.1': { input: 2, cached: 0.5, output: 8 },
      'gpt-5': { input: 1.25, cached: 0.125, output: 10 },
      'gpt-5-codex': { input: 1.25, cached: 0.125, output: 10 },
      'gpt-5.2-codex': { input: 1.75, cached: 0.175, output: 14 },
      'claude-sonnet-4-5': { input: 3, cached: 0.3, output: 15 },
      'gemini-2.5-flash': { input: 0.3, cached: 0.03, output: 2.5 },
    },
  }

  private readonly totals = new Map<string, ProviderTotals>()
  private readonly confirmed = new Map<string, UsageMeter>()
  private readonly waiting = new Set<() => void>()
  private readonly timer: NodeJS.Timeout
  private last = ''
  private meters: UsageMeter[] = []

  constructor(private readonly events: EventBus) {
    events.subscribe(0, (e) => {
      if ((e.type === 'usage.recorded' || e.type === 'usage.window') && e.payload.provider !== retiredProvider)
        this.provider(e.payload.provider).apply(e)
      if (e.type === 'usage.limits') {
        for (const m of this.confirmed.values()) if (m.limit !== this.value(e.payload, m)) this.confirmed.delete(key(m))
        this.settings = e.payload
      }
      if (e.type === 'usage.state') this.meters = e.payload.meters
      if (e.type === 'usage.confirmed') for (const m of e.payload.meters) this.confirmed.set(key(m), m)
    })
    this.evaluate()
    this.timer = setInterval(() => this.evaluate(), 10000).unref()
  }
  close() {
    clearInterval(this.timer)
  }
  get paused() {
    return this.meters.some((m) => m.state === 'paused')
  }

  private provider(id: string) {
    let entry = this.totals.get(id)
    if (!entry) this.totals.set(id, (entry = new ProviderTotals(id)))
    return entry
  }
  providers(ids: string[] = []) {
    const now = new Date().toISOString()
    return [...new Set([...ids, ...this.totals.keys()])].map((id) => this.provider(id).status(now))
  }

  observe(provider: string, windows: PlanWindow[], taskId: string | null = null, agentId?: string) {
    if (!plans.has(provider)) return false
    let measured = false
    for (const raw of windows) {
      const parsed = planWindow.safeParse(raw)
      if (!parsed.success) continue
      const points = this.provider(provider).observe(this.events, parsed.data, taskId, agentId)
      if (points !== null) measured = true
    }
    this.evaluate()
    return measured
  }

  configure(patch: Params<'limits.set'>) {
    const revision = nextRevision(this.settings.revision, patch.revision)
    if (patch.plans?.some((row) => !plans.has(row.provider))) throw new Rejected('usage.invalidProvider')
    this.events.publish({ type: 'usage.limits', payload: { ...this.settings, ...patch, revision } })
    this.evaluate()
    return this.settings
  }

  available(provider: string, unit: 'usd' | 'percent' | 'tokens') {
    const { paused, meters } = this.evaluate()
    if (paused) return 0
    const remaining = meters
      .filter((m) => m.unit === unit && (!m.provider || m.provider === provider) && m.state !== 'confirmed')
      .map((m) => m.limit - (m.used - m.through))
    if (unit === 'tokens') return remaining.length ? Math.max(0, Math.min(...remaining)) : Number.MAX_SAFE_INTEGER
    if (unit === 'usd') {
      for (const limit of Object.values(this.settings.usd)) if (limit !== null) remaining.push(limit)
    } else {
      for (const rule of this.settings.plans) {
        if (rule.provider === provider && !meters.some((m) => m.provider === provider && m.window === rule.window))
          remaining.push(rule.percent)
      }
    }
    return Math.max(0, Math.min(...remaining))
  }

  confirm() {
    this.evaluate()
    if (!this.paused) throw new Rejected('usage.notPaused')
    this.events.publish({
      type: 'usage.confirmed',
      payload: { meters: this.meters.filter((m) => m.state === 'paused') },
    })
    return this.evaluate()
  }

  private value(settings: UsageLimits, m: UsageMeter) {
    return m.provider === null
      ? settings.usd[m.window === 'day' ? 'day' : 'month']
      : settings.plans.find((p) => p.provider === m.provider && p.window === m.window)?.percent
  }

  private meter(provider: string | null, window: string, period: string, limit: number, used: number): UsageMeter {
    const m: UsageMeter = {
      provider,
      window,
      period,
      limit,
      used,
      unit: provider ? 'percent' : 'usd',
      through: 0,
      state: 'normal',
    }
    m.through = this.confirmed.get(key(m))?.used ?? 0
    const current = Number((used - m.through).toPrecision(14))
    if (provider && m.through) m.state = 'confirmed'
    else if (current >= limit) m.state = 'paused'
    else if (current / limit >= 0.8) m.state = 'warning'
    return m
  }

  evaluate() {
    const date = localDate(new Date().toISOString())
    const rows = this.providers()
    const meters: UsageMeter[] = []
    for (const window of ['day', 'month'] as const) {
      const limit = this.settings.usd[window]
      if (limit && rows.some((row) => row[window]?.usd != null))
        meters.push(
          this.meter(
            null,
            window,
            window === 'day' ? date : date.slice(0, 7),
            limit,
            rows.reduce((n, row) => n + (row[window]?.usd ?? 0), 0),
          ),
        )
    }
    for (const rule of this.settings.plans) {
      const window = rows.find((r) => r.provider === rule.provider)?.windows.find((w) => w.id === rule.window)
      if (window) meters.push(this.meter(rule.provider, window.id, window.period, rule.percent, window.percent))
    }
    const prior = this.meters
    this.meters = meters
    for (const meter of meters) {
      const old = prior.find((m) => key(m) === key(meter))
      if (meter.state === old?.state || !['warning', 'paused'].includes(meter.state)) continue
      const params = {
        provider: meter.provider ?? 'api',
        window: meter.window,
        used: meter.used,
        limit: meter.limit,
        unit: meter.unit,
      }
      if (!old || old.state !== 'warning')
        this.events.publish({
          type: 'usage.warning',
          payload: { meter, notice: notice('usage.globalWarning', params) },
        })
      if (meter.state === 'paused')
        this.events.publish({ type: 'usage.paused', payload: { meter, notice: notice('usage.globalLimit', params) } })
    }
    if (!this.paused) for (const wake of this.waiting) wake()
    const state = { paused: this.paused, meters }
    const value = JSON.stringify([date, state, rows.flatMap((r) => r.windows.map((w) => w.period))])
    if (this.last !== value) {
      this.last = value
      this.events.publish({ type: 'usage.state', payload: state })
    }
    return state
  }

  async wait(signal: AbortSignal) {
    signal.throwIfAborted()
    if (!this.paused) return
    this.evaluate()
    while (this.paused) {
      await new Promise<void>((resolve) => {
        const wake = () => {
          this.waiting.delete(wake)
          signal.removeEventListener('abort', wake)
          clearTimeout(timer)
          resolve()
        }
        const timer = setTimeout(wake, 30000)
        this.waiting.add(wake)
        signal.addEventListener('abort', wake, { once: true })
      })
      signal.throwIfAborted()
      this.evaluate()
    }
  }
}
