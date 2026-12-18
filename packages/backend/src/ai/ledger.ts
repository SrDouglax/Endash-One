import { randomUUID } from 'node:crypto'
import type {
  Agent,
  BackendEvent,
  PlanWindow,
  PendingDecision,
  Preset,
  Spending,
  TaskAccount,
  UsageStatus,
} from '@endash/protocol'
import type { EventBus } from '../events.js'
import type { UsagePolicy } from '../core/limit.js'
import { TaskBudgets } from './budgets.js'
import { plans } from '../core/usage.js'
import type { Catalog } from '../providers/setup/catalog.js'
import { notice, Rejected } from './errors.js'

type Measurement = { input?: number; output?: number; cached?: number; usd?: number }
type Activity = Extract<BackendEvent, { type: 'usage.window' | 'usage.recorded' }>
const levels = ['normal', 'warning', 'finishNow', 'overBudget'] as const

function add(list: Spending[], event: Activity) {
  const { provider } = event.payload
  let row = list.find((r) => r.provider === provider)
  if (!row) {
    row = { provider, usd: null, tokens: 0, estimated: false, percent: {}, turns: 0, milliseconds: 0, unmeasuredTurns: 0 }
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
    row.tokens += (p.input ?? 0) + (p.output ?? 0)
    row.estimated ||= p.estimated
  }
}

export class Ledger {
  private readonly pending = new Map<string, PendingDecision>()
  private readonly accounts = new Map<string, TaskAccount>()
  private readonly budgets = new TaskBudgets((id) => this.task(id))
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
    if (e.type === 'usage.decisionPending') this.pending.set(e.payload.taskId, e.payload)
    if (e.type === 'usage.decided' || e.type === 'usage.closed') this.pending.delete(e.payload.taskId)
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
      this.budgets.syncParent(this.task(t.taskId))
    }
    if (e.type === 'usage.granted') {
      const t = this.task(e.payload.taskId)
      t.budget = Number(((t.budget ?? 0) + e.payload.amount).toPrecision(14))
      this.update(t)
      this.budgets.syncParent(t)
    }
    if (e.type === 'usage.closed') {
      const t = this.task(e.payload.taskId)
      this.budgets.review(t, false)
      t.closed = true
      this.open.delete(t.taskId)
      this.recent.push(t.taskId)
      if (this.recent.length > 200) this.recent.shift()
      const agent = this.agents.get(t.agentId)
      if (agent) agent.taskIds = agent.taskIds.filter((id) => id !== t.taskId)
      if (e.payload.returned !== null && e.payload.returned > 0) t.remaining = 0
      this.budgets.syncParent(t)
    }
    if ((e.type === 'usage.recorded' || e.type === 'usage.window') && e.payload.taskId) {
      let t: TaskAccount | undefined = this.accounts.get(e.payload.taskId)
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

  private update(t: TaskAccount) {
    const values = t.spending.flatMap((row) =>
      t.unit === 'usd' && row.usd !== null
        ? [row.usd]
        : t.unit === 'tokens' && row.tokens > 0 && !plans.has(row.provider)
          ? [row.tokens]
          : t.unit === 'percent' && row.provider === t.provider
          ? Object.values(row.percent)
          : [],
    )
    t.spent = !values.length ? null : t.unit !== 'percent' ? values.reduce((a, b) => a + b, 0) : Math.max(...values)
    if (t.spent !== null) t.spent = Number(t.spent.toPrecision(14))
    this.budgets.update(t)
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
      pendingDecisions: [...this.pending.values()],
      limits: this.policy.settings,
      providers,
      agents,
      tasks: [...this.recent, ...this.open].map((id) => this.task(id)),
    }
  }

  budget(provider: string, preset: Preset | undefined, parentTask: string | null) {
    return this.budgets.allocate(provider, preset, parentTask, this.policy.settings)
  }

  start(agent: Agent, preset: Preset | undefined, parentTask: string | null = null) {
    const taskId = randomUUID()
    const { id: agentId, provider } = agent
    const allocation = this.budget(provider, preset, parentTask)
    this.events.publish({
      type: 'task.started',
      agentId,
      payload: { taskId, agentId, provider, parentTask, ...allocation },
    })
    this.budgets.review(this.task(taskId), true)
    this.notify(this.task(taskId), 0)
    return taskId
  }

  exhausted(taskId: string) {
    return this.budgets.exhausted(this.task(taskId))
  }

  finish(taskId: string) {
    this.watch(taskId, () => this.budgets.review(this.task(taskId), false))
  }

  available(t: TaskAccount) {
    if (!t.unit || !t.provider || !t.parentTask || t.budget === null || t.closed) return 0
    const parent = this.task(t.parentTask)
    if (parent.closed) return 0
    return Math.max(
      0,
      Number(
        Math.min(
          parent.remaining ?? 0,
          this.policy.settings.presets[t.unit].large - t.budget,
          this.policy.available(t.provider, t.unit),
        ).toPrecision(14),
      ),
    )
  }

  grant(taskId: string, amount: number, kind: 'usd' | 'percent' | 'tokens', parent?: string) {
    const t = this.task(taskId)
    if (t.closed || t.unit !== kind || t.budget === null || (parent && t.parentTask !== parent))
      throw new Rejected('usage.invalidGrant')
    if (t.parentTask && Number((this.task(t.parentTask).remaining ?? 0).toPrecision(14)) < amount)
      throw new Rejected('usage.insufficient')
    if ((parent && amount > this.available(t)) || (kind === 'percent' && t.budget + amount > 100))
      throw new Rejected('usage.invalidGrant')
    this.events.publish({
      type: 'usage.granted',
      agentId: t.agentId,
      payload: { taskId, agentId: t.agentId, amount, unit: kind },
    })
    if (t.budget > (t.spent ?? 0)) this.budgets.review(t, true)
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
          returned: t.parentTask && t.budget !== null && t.remaining !== null ? Math.max(0, t.remaining) : null,
        },
      })
  }

  level(taskId: string) {
    return this.task(taskId).level
  }

  private watch<T>(taskId: string | null, action: () => T) {
    const before = new Map<TaskAccount, number>()
    let current = taskId ? this.task(taskId) : undefined
    while (current) {
      before.set(current, levels.indexOf(current.level))
      for (const child of this.budgets.sharing(current)) before.set(child, levels.indexOf(child.level))
      current = current.parentTask ? this.task(current.parentTask) : undefined
    }
    const result = action()
    for (const [t, index] of before) this.notify(t, index)
    return result
  }

  private notify(task: TaskAccount, previous: number) {
    const { agentId, taskId, unit, remaining } = task
    if (!unit || remaining === null) return
    for (const level of levels.slice(previous + 1, levels.indexOf(task.level) + 1)) {
      this.events.publish({
        type: 'agent.notice',
        agentId,
        payload: { agentId, notice: notice('usage.' + level, { remaining, unit, taskId }) },
      })
    }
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
