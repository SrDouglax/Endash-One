import type { Catalog } from '../providers/setup/catalog.js'
import { randomUUID } from 'node:crypto'
import type { Agent, Balance, Preset, Usage } from '@endash/protocol'
import type { EventBus } from '../events.js'
import { CreditPolicy } from '../core/limit.js'
import { notice, Rejected } from './errors.js'

export class Ledger {
  private readonly accounts = new Map<string, Balance>()

  constructor(
    private readonly events: EventBus,
    readonly policy: CreditPolicy,
    private readonly catalog: Catalog,
  ) {
    events.subscribe(0, (e) => {
      if (e.type === 'task.started') {
        const task = e.payload
        this.accounts.set(task.taskId, { ...task, spent: 0, remaining: task.granted, closed: false })
        if (task.parentTask) this.get(task.parentTask).remaining -= task.granted
      }
      if (e.type === 'credits.granted') {
        const account = this.get(e.payload.taskId)
        if (account.parentTask) this.get(account.parentTask).remaining -= e.payload.credits
        account.granted += e.payload.credits
        account.remaining += e.payload.credits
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
        if (this.accounts.size > 1000) {
          for (const [id, old] of this.accounts)
            if (old.closed) {
              this.accounts.delete(id)
              break
            }
        }
      }
    })
    for (const account of [...this.accounts.values()].reverse()) {
      if (!account.closed) {
        const { agentId, taskId } = account
        events.publish({
          type: 'task.stopped',
          agentId,
          payload: { agentId, taskId, actor: 'system', cause: 'recovery' },
        })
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
    return {
      window: this.policy.window,
      settings,
      spent,
      paused,
      defaultLimit: CreditPolicy.defaultLimit,
      configured: this.policy.configured,
      balances: [...this.accounts.values()],
    }
  }

  start(agentId: string, preset: Preset, parentTask: string | null = null) {
    const taskId = randomUUID()
    const requested = this.policy.settings.presets[preset]
    const granted = parentTask ? Math.min(requested, this.get(parentTask).remaining) : requested
    if (granted <= 0) throw new Rejected('credits.insufficient')
    this.events.publish({ type: 'task.started', agentId, payload: { agentId, taskId, parentTask, granted } })
    return taskId
  }

  grant(taskId: string, credits: number, parent?: string) {
    const account = this.get(taskId)
    if (account.closed || (parent && parent !== account.parentTask)) throw new Rejected('credits.taskUnknown')
    if (account.parentTask && this.get(account.parentTask).remaining < credits)
      throw new Rejected('credits.insufficient')
    this.events.publish({
      type: 'credits.granted',
      agentId: account.agentId,
      payload: { taskId, agentId: account.agentId, parentTask: account.parentTask, credits },
    })
    return account
  }

  embedding(provider: string, model: string, input: number) {
    const { prices } = this.policy.settings
    const rate = prices[provider + '/' + model] ?? this.catalog.price(provider, model) ?? prices[model]
    const credits = rate ? (rate.input * input) / 10000 : 1
    this.events.publish({ type: 'credits.embedding', payload: { provider, model, input, credits } })
    this.policy.evaluate()
  }

  close(taskId: string) {
    const { agentId, closed, remaining } = this.get(taskId)
    if (!closed)
      this.events.publish({
        type: 'credits.returned',
        agentId,
        payload: { agentId, taskId, credits: Math.max(0, remaining) },
      })
  }

  level(taskId: string) {
    const { remaining, granted } = this.get(taskId)
    if (remaining < -granted * 0.05) return 'overBudget'
    if (remaining <= 0) return 'finishNow'
    if (remaining <= granted * 0.2) return 'warning'
    return 'normal'
  }

  priced({ model, provider }: Agent) {
    const { prices } = this.policy.settings
    return (
      prices[provider + '/' + model] ??
      this.catalog.price(provider, model) ??
      prices[model] ??
      prices[model.split('/').at(-1)!]
    )
  }

  charge(taskId: string, agent: Agent, usage: Usage) {
    const { model, provider } = agent
    const { agentId } = this.get(taskId)
    const before = this.level(taskId)
    const rate = this.priced(agent)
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
    this.events.publish({
      type: 'credits.charged',
      agentId,
      payload: { taskId, agentId, provider, model, usage, credits, source },
    })
    const levels = ['normal', 'warning', 'finishNow', 'overBudget']
    for (const level of levels.slice(levels.indexOf(before) + 1, levels.indexOf(this.level(taskId)) + 1)) {
      this.events.publish({
        type: 'agent.notice',
        agentId,
        payload: { agentId, notice: notice('credits.' + level, { remaining: this.get(taskId).remaining }) },
      })
    }
    this.policy.evaluate()
  }
}
