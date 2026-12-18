import { nextRevision } from '../revision.js'
import type { CreditSettings } from '@endash/protocol'
import { notice, Rejected } from '../ai/errors.js'
import type { EventBus } from '../events.js'

export class CreditPolicy {
  static readonly defaultLimit: CreditSettings['limit'] = null
  configured = false
  settings: CreditSettings = {
    revision: 0,
    limit: CreditPolicy.defaultLimit,
    presets: { small: 10, medium: 50, large: 200 },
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
  private session = 0
  private totals = new Map<string, number>()
  private through = 0
  private confirmedAt = ''
  private warned = false
  private period = ''
  private readonly waiting = new Set<() => void>()
  paused = false
  private last = ''
  private readonly timer: NodeJS.Timeout

  constructor(private readonly events: EventBus) {
    events.subscribe(0, (e) => {
      if (e.type === 'credits.settings') {
        if (
          this.settings.limit?.window !== e.payload.limit?.window ||
          this.settings.limit?.credits !== e.payload.limit?.credits
        ) {
          this.through = 0
          this.warned = false
        }
        this.settings = { revision: 0, ...e.payload }
        this.configured = true
      }
      if (e.type === 'credits.charged' || e.type === 'credits.embedding') {
        for (const length of [7, 10]) {
          const key = this.local(e.timestamp).slice(0, length)
          this.totals.set(key, (this.totals.get(key) ?? 0) + e.payload.credits)
        }
        this.session += e.payload.credits
      }
      if (e.type === 'credits.confirmed') {
        this.through = e.payload.through
        this.confirmedAt = this.key(e.timestamp)
        this.warned = false
      }
    })
    this.session = 0
    if (this.settings.limit?.window === 'session') this.through = 0
    this.evaluate()
    this.timer = setInterval(() => this.evaluate(), 30000).unref()
  }

  close() {
    clearInterval(this.timer)
  }

  get window() {
    const period = this.key()
    const through = period === this.confirmedAt ? this.through : 0
    const spent = this.spent
    return { period, limit: this.settings.limit, spent, through, used: spent - through, paused: this.paused }
  }

  private local(timestamp: string) {
    const time = new Date(timestamp)
    return new Date(time.getTime() - time.getTimezoneOffset() * 60000).toISOString()
  }

  private key(timestamp = new Date().toISOString()) {
    const window = this.settings.limit?.window
    return window === 'session' || !window ? 'session' : this.local(timestamp).slice(0, window === 'day' ? 10 : 7)
  }

  get spent() {
    const key = this.key()
    return key === 'session' ? this.session : (this.totals.get(key) ?? 0)
  }

  configure(settings: CreditSettings) {
    this.events.publish({
      type: 'credits.settings',
      payload: { ...settings, revision: nextRevision(this.settings.revision, settings.revision) },
    })
    this.evaluate()
  }

  confirm() {
    this.evaluate()
    if (!this.paused) throw new Rejected('credits.notPaused')
    this.events.publish({ type: 'credits.confirmed', payload: { through: this.spent } })
    this.evaluate()
  }

  evaluate() {
    const key = this.key()
    if (this.period !== key) {
      this.period = key
      this.warned = false
    }
    const limit = this.settings.limit?.credits
    const spent = this.spent - (key === this.confirmedAt ? this.through : 0)
    if (limit && spent >= limit * 0.8 && !this.warned) {
      this.warned = true
      this.events.publish({
        type: 'credits.warning',
        payload: { notice: notice('credits.globalWarning', { spent, limit }) },
      })
    }
    if (limit && spent >= limit) {
      if (!this.paused)
        this.events.publish({
          type: 'credits.paused',
          payload: { notice: notice('credits.globalLimit', { spent, limit }) },
        })
      this.paused = true
    } else {
      this.paused = false
      for (const wake of this.waiting) wake()
    }
    const payload = this.window
    const value = JSON.stringify(payload)
    if (this.last !== value) {
      this.last = value
      this.events.publish({ type: 'credits.window', payload })
    }
  }

  async wait(signal: AbortSignal) {
    signal.throwIfAborted()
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
