import type { Catalog } from '../providers/setup/catalog.js'
import { randomUUID } from 'node:crypto'
import type { Agent, Balance, Preset, Usage } from '@endash/protocol'
import type { EventBus } from '../events.js'
import type { CreditPolicy } from '../core/limit.js'
import { notice, Rejected } from './errors.js'

export class Ledger {
  private readonly accounts = new Map<string, Balance>()

  constructor(private readonly events: EventBus, readonly policy: CreditPolicy, private readonly catalog: Catalog) {
    events.subscribe(0, e => {
      if (e.type === 'task.started') {
        const task = e.payload
        this.accounts.set(task.taskId, { ...task, spent: 0, remaining: task.granted, closed: false })
        if (task.parentTask) this.get(task.parentTask).remaining -= task.granted
      }
      if (e.type === 'credits.charged') {
        const account = this.get(e.payload.taskId)
        account.spent += e.payload.credits
        account.remaining -= e.payload.credits
      }
      if (e.type === 'credits.returned') {
        const account = this.get(e.payload.taskId)
        if (account.parentTask) {
          const parent = this.get(account.parentTask)
          parent.remaining += account.remaining
          parent.spent += account.spent
        }
        account.remaining = 0
        account.closed = true
      }
    })
    for (const account of [...this.accounts.values()].reverse()) {
      if (!account.closed) {
        const { agentId, taskId } = account
        events.publish({ type: 'task.stopped', agentId, payload: { agentId, taskId } })
        this.close(taskId)
      }
    }
  }

  get(taskId: string) {
    const account = this.accounts.get(taskId)
    if (!account) throw new Rejected('credits.taskUnknown')
    return account
  }

  status() {
    this.policy.evaluate()
    const { settings, spent, paused } = this.policy
    return { settings, spent, paused, balances: [...this.accounts.values()] }
  }

  start(agentId: string, preset: Preset, parentTask: string | null = null) {
    const taskId = randomUUID()
    const requested = this.policy.settings.presets[preset]
    const granted = parentTask ? Math.min(requested, this.get(parentTask).remaining) : requested
    if (granted <= 0) throw new Rejected('credits.insufficient')
    this.events.publish({ type: 'task.started', agentId, payload: { agentId, taskId, parentTask, granted } })
    return taskId
  }

  close(taskId: string) {
    const { agentId, closed, remaining } = this.get(taskId)
    if (!closed) this.events.publish({ type: 'credits.returned', agentId,
      payload: { agentId, taskId, credits: Math.max(0, remaining) } })
  }

  level(taskId: string) {
    const { remaining, granted } = this.get(taskId)
    if (remaining < -granted * 0.05) return 'overBudget'
    if (remaining <= 0) return 'finishNow'
    if (remaining <= granted * 0.2) return 'warning'
    return 'normal'
  }

  charge(taskId: string, { model, provider }: Agent, usage: Usage) {
    const { agentId } = this.get(taskId)
    const before = this.level(taskId)
    const { prices } = this.policy.settings
    const rate = prices[provider + '/' + model] ?? this.catalog.price(provider, model) ?? prices[model] ?? prices[model.split('/').at(-1)!]
    let credits = 1 + usage.milliseconds / 60000
    let source: 'tokens' | 'reported' | 'estimate' = 'estimate'
    if (usage.usd !== undefined) {
      source = 'reported'
      credits = usage.usd * 100
    } else if (rate && (usage.input || usage.output)) {
      source = 'tokens'
      const input = usage.input ?? 0
      const cached = Math.min(input, usage.cached ?? 0)
      credits = ((input - cached) * rate.input + cached * rate.cached + (usage.output ?? 0) * rate.output) / 10000
    }
    this.events.publish({ type: 'credits.charged', agentId,
      payload: { taskId, agentId, provider, model, usage, credits, source } })
    const levels = ['normal','warning','finishNow','overBudget']
    for (const level of levels.slice(levels.indexOf(before) + 1, levels.indexOf(this.level(taskId)) + 1)) {
      this.events.publish({ type: 'agent.notice', agentId,
        payload: { agentId, notice: notice('credits.' + level, { remaining: this.get(taskId).remaining }) } })
    }
    this.policy.evaluate()
  }
}
