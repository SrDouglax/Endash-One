import { randomUUID } from 'node:crypto'
import type { Agent, BackendEvent, PlanWindow, Preset, Spending, TaskUsage, UsageStatus } from '@endash/protocol'
import type { EventBus } from '../events.js'
import type { UsagePolicy } from '../core/limit.js'
import { plans } from '../core/usage.js'
import type { Catalog } from '../providers/setup/catalog.js'
import { notice, Rejected } from './errors.js'

type Measurement = { input?: number; output?: number; cached?: number; usd?: number }
type Activity = Extract<BackendEvent, { type: 'usage.window' | 'usage.recorded' }>
const levels = ['normal', 'warning', 'finishNow', 'overBudget'] as const
function unit(provider: string) {
  return plans.has(provider) ? 'percent' : 'usd'
}

function add(list: Spending[], event: Activity) {
  const { provider } = event.payload
  let row = list.find((r) => r.provider === provider)
  if (!row) {
    row = { provider, usd: null, estimated: false, percent: {}, turns: 0, milliseconds: 0, unmeasuredTurns: 0 }
    list.push(row)
  }
  if (event.type === 'usage.window') {
    const { window, points } = event.payload
    if (points !== null) row.percent[window.id] = (row.percent[window.id] ?? 0) + points
  } else {
    const p = event.payload
    row.turns++
    row.milliseconds += p.milliseconds
    if (!p.measured) row.unmeasuredTurns++
    if (p.usd !== null) row.usd = (row.usd ?? 0) + p.usd
    row.estimated ||= p.estimated
  }
}

export class Ledger {
  private readonly accounts = new Map<string, TaskUsage>()
  private readonly children = new Map<string, Set<string>>()
  private readonly agents = new Map<string, UsageStatus['agents'][number]>()
  private readonly periods = new Map<string, string>()
  private readonly open = new Set<string>()
  private readonly recent: string[] = []

  constructor(
    private readonly events: EventBus,
    readonly policy: UsagePolicy,
    private readonly catalog: Catalog,
    private readonly providerIds: () => string[],
  ) {
    events.subscribe(0, (e) => this.apply(e))
    for (const account of [...this.accounts.values()].reverse()) {
      if (account.closed) continue
      const { agentId, taskId } = account
      events.publish({
        type: 'task.stopped',
        agentId,
        payload: { agentId, taskId, actor: 'system', cause: 'recovery' },
      })
      this.close(taskId)
    }
  }

  private apply(e: BackendEvent) {
    if (e.type === 'agent.deleted') this.agents.delete(e.payload.agentId)
    if (e.type === 'usage.window') {
      const { provider, window } = e.payload
      const key = JSON.stringify([provider, window.id])
      if (this.periods.get(key) !== window.period) {
        this.periods.set(key, window.period)
        for (const agent of this.agents.values()) {
          const row = agent.spending.find((r) => r.provider === provider)
          if (row) delete row.percent[window.id]
        }
      }
    }
    if (e.type === 'task.started') {
      const t = e.payload
      this.open.add(t.taskId)
      const agent = this.agents.get(t.agentId) ?? {
        agentId: t.agentId,
        spending: [],
        taskIds: [] as string[],
        lastTaskId: t.taskId,
      }
      agent.taskIds.push(t.taskId)
      agent.lastTaskId = t.taskId
      this.agents.set(t.agentId, agent)
      this.accounts.set(t.taskId, {
        ...t,
        reserved: 0,
        spent: null,
        remaining: t.budget,
        closed: false,
        level: 'normal',
        spending: [],
      })
      if (t.parentTask && t.budget !== null) {
        const ids = this.children.get(t.parentTask) ?? new Set<string>()
        ids.add(t.taskId)
        this.children.set(t.parentTask, ids)
        this.update(this.task(t.parentTask))
      }
    }
    if (e.type === 'usage.granted') {
      const t = this.task(e.payload.taskId)
      t.budget = (t.budget ?? 0) + e.payload.amount
      this.update(t)
      if (t.parentTask) this.update(this.task(t.parentTask))
    }
    if (e.type === 'usage.closed') {
      const t = this.task(e.payload.taskId)
      t.closed = true
      this.open.delete(t.taskId)
      this.recent.push(t.taskId)
      if (this.recent.length > 200) this.recent.shift()
      const agent = this.agents.get(t.agentId)
      if (agent) agent.taskIds = agent.taskIds.filter((id) => id !== t.taskId)
      if (e.payload.returned !== null && e.payload.returned > 0) t.remaining = 0
      if (t.parentTask) {
        const parent = this.task(t.parentTask)
        const ids = this.children.get(t.parentTask)
        ids?.delete(t.taskId)
        if (!ids?.size) this.children.delete(t.parentTask)
        this.update(parent)
      }
    }
    if ((e.type === 'usage.recorded' || e.type === 'usage.window') && e.payload.taskId) {
      let t: TaskUsage | undefined = this.accounts.get(e.payload.taskId)
      if (!t) return
      const direct = this.agents.get(t.agentId)
      if (direct) add(direct.spending, e)
      while (t) {
        add(t.spending, e)
        this.update(t)
        if (!t.parentTask) break
        t = this.accounts.get(t.parentTask)
      }
    }
  }

  private update(t: TaskUsage) {
    const values = t.spending.flatMap((row) =>
      t.unit === 'usd' && row.usd !== null
        ? [row.usd]
        : t.unit === 'percent' && row.provider === t.provider
          ? Object.values(row.percent)
          : [],
    )
    t.spent = !values.length ? null : t.unit === 'usd' ? values.reduce((a, b) => a + b, 0) : Math.max(...values)
    if (t.budget === null) return
    t.reserved = 0
    for (const id of this.children.get(t.taskId) ?? []) {
      const child = this.task(id)
      t.reserved += Math.max(0, (child.budget ?? 0) - (child.spent ?? 0))
    }
    const left = Number((t.budget - (t.spent ?? 0)).toPrecision(14))
    t.remaining = left - t.reserved
    t.level =
      left < -t.budget * 0.05 ? 'overBudget' : left <= 0 ? 'finishNow' : left / t.budget <= 0.2 ? 'warning' : 'normal'
  }

  task(id: string) {
    const task = this.accounts.get(id)
    if (!task) throw new Rejected('usage.taskUnknown')
    return task
  }

  status(): UsageStatus {
    const state = this.policy.evaluate()
    const providers = this.policy.providers(this.providerIds())
    const active = new Set(providers.flatMap((p) => p.windows.map((w) => JSON.stringify([p.provider, w.id]))))
    const agents = [...this.agents.values()].map((agent) => ({
      ...agent,
      spending: agent.spending.map((row) => ({
        ...row,
        percent: Object.fromEntries(
          Object.entries(row.percent).filter(([id]) => active.has(JSON.stringify([row.provider, id]))),
        ),
      })),
    }))
    return {
      ...state,
      limits: this.policy.settings,
      providers,
      agents,
      tasks: [...this.recent, ...this.open].map((id) => this.task(id)),
    }
  }

  budget(provider: string, preset: Preset | undefined, parentTask: string | null) {
    const kind = unit(provider)
    const parent = parentTask ? this.task(parentTask) : null
    const same = parent && parent.unit === kind && (kind === 'usd' || parent.provider === provider)
    let budget = preset ? this.policy.settings.presets[kind][preset] : null
    if (parent) {
      if (parent.closed || parent.level === 'overBudget') throw new Rejected('usage.heavyActionBlocked')
      budget = same && parent.remaining !== null ? Math.min(budget ?? parent.remaining, parent.remaining) : null
    }
    if (budget !== null && budget <= 0) throw new Rejected('usage.insufficient')
    return budget
  }

  start(agent: Agent, preset: Preset | undefined, parentTask: string | null = null) {
    const taskId = randomUUID()
    const { id: agentId, provider } = agent
    const budget = this.budget(provider, preset, parentTask)
    const kind = unit(provider)
    this.events.publish({
      type: 'task.started',
      agentId,
      payload: { taskId, agentId, provider, parentTask, unit: kind, budget },
    })
    return taskId
  }

  grant(taskId: string, amount: number, kind: 'usd' | 'percent', parent?: string) {
    const t = this.task(taskId)
    if (t.closed || t.unit !== kind || t.budget === null || (parent && t.parentTask !== parent))
      throw new Rejected('usage.invalidGrant')
    if (t.parentTask && (this.task(t.parentTask).remaining ?? 0) < amount) throw new Rejected('usage.insufficient')
    if (
      (parent && t.budget + amount > this.policy.settings.presets[kind].large) ||
      (kind === 'percent' && t.budget + amount > 100)
    )
      throw new Rejected('usage.invalidGrant')
    this.events.publish({
      type: 'usage.granted',
      agentId: t.agentId,
      payload: { taskId, agentId: t.agentId, amount, unit: kind },
    })
    return t
  }

  close(taskId: string) {
    const t = this.task(taskId)
    if (!t.closed)
      this.events.publish({
        type: 'usage.closed',
        agentId: t.agentId,
        payload: {
          agentId: t.agentId,
          taskId,
          returned: t.parentTask && t.remaining !== null ? Math.max(0, t.remaining) : null,
        },
      })
  }

  level(taskId: string) {
    return this.task(taskId).level
  }

  private watch<T>(taskId: string | null, action: () => T) {
    const before = new Map<TaskUsage, number>()
    let current = taskId ? this.task(taskId) : undefined
    while (current) {
      before.set(current, levels.indexOf(current.level))
      current = current.parentTask ? this.task(current.parentTask) : undefined
    }
    const result = action()
    for (const [t, index] of before) {
      for (const level of levels.slice(index + 1, levels.indexOf(t.level) + 1)) {
        const { agentId } = t
        this.events.publish({
          type: 'agent.notice',
          agentId,
          payload: {
            agentId,
            notice: notice('usage.' + level, { remaining: t.remaining!, unit: t.unit!, taskId: t.taskId }),
          },
        })
      }
    }
    return result
  }

  windows(taskId: string, provider: string, rows: PlanWindow[], baseline: boolean) {
    return this.watch(taskId, () =>
      this.policy.observe(provider, rows, baseline ? null : taskId, this.task(taskId).agentId),
    )
  }

  record(
    taskId: string | null,
    { provider, model }: Pick<Agent, 'provider' | 'model'>,
    usage: Measurement,
    milliseconds: number,
    measured = false,
  ) {
    const { prices } = this.policy.settings
    const rate =
      prices[provider + '/' + model] ??
      this.catalog.price(provider, model) ??
      (Object.hasOwn(prices, model) ? prices[model] : undefined)
    const { input, output, cached } = usage
    let usd = plans.has(provider) ? null : (usage.usd ?? null)
    let estimated = false
    if (
      !plans.has(provider) &&
      usd === null &&
      rate &&
      input !== undefined &&
      output !== undefined &&
      (input > 0 || output > 0)
    ) {
      const hits = Math.min(input, cached ?? 0)
      usd = ((input - hits) * rate.input + hits * rate.cached + output * rate.output) / 1_000_000
      estimated = true
    }
    const agentId = taskId ? this.task(taskId).agentId : undefined
    this.watch(taskId, () =>
      this.events.publish({
        type: 'usage.recorded',
        agentId,
        payload: {
          taskId,
          agentId: agentId ?? null,
          provider,
          model,
          input,
          output,
          cached,
          usd,
          estimated,
          measured: measured || usd !== null,
          milliseconds,
        },
      }),
    )
    this.policy.evaluate()
  }
}
