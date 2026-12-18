import { z } from 'zod'

const obj = z.strictObject
const id = z.string().min(1).max(512)
const count = z.int().nonnegative()
const value = z.number().nonnegative()
const amount = z.number().positive()
const percentage = amount.max(100)
const empty = obj({})
const local = obj({ agentId: id, taskId: id })
const unit = z.enum(['usd', 'percent', 'tokens'])
export const tokenPresets = { small: 200000, medium: 1000000, large: 5000000 }
const presets = (number: z.ZodNumber) =>
  obj({ small: number, medium: number, large: number }).refine((p) => p.small <= p.medium && p.medium <= p.large)
const pricing = obj({ input: value, output: value, cached: value })
const plan = obj({ provider: id, window: id, percent: percentage })
export const defaultDecisionTimeoutMs = 30000
const decisionTimeoutMs = z.int().min(100).max(300000)
const limits = obj({
  decisionTimeoutMs,
  revision: count,
  usd: obj({ day: amount.nullable(), month: amount.nullable() }),
  plans: z
    .array(plan)
    .max(500)
    .refine((rows) => new Set(rows.map((r) => JSON.stringify([r.provider, r.window]))).size === rows.length),
  presets: obj({ usd: presets(amount), percent: presets(percentage), tokens: presets(amount).default(tokenPresets) }),
  prices: z.record(id, pricing),
})
export const planWindow = obj({
  id,
  percent: value,
  minutes: z.int().positive().nullable(),
  resetAt: z.iso.datetime({ offset: true }).nullable(),
})
const reading = planWindow.extend({ observedAt: z.iso.datetime(), period: id })
const money = obj({ period: id, usd: value.nullable(), estimated: z.boolean(), unmeasuredTurns: count })
const fallback = { turns: count, milliseconds: value, unmeasuredTurns: count }
const provider = obj({
  provider: id,
  kind: z.enum(['plan', 'api']),
  ...fallback,
  windows: z.array(reading),
  day: money.nullable(),
  month: money.nullable(),
})
const spending = obj({
  provider: id,
  ...fallback,
  usd: value.nullable(),
  tokens: value.default(0),
  estimated: z.boolean(),
  percent: z.record(id, value),
})
const task = local.extend({
  parentTask: id.nullable(),
  provider: id.nullable(),
  unit: unit.nullable(),
  budget: amount.nullable(),
  budgetMode: z.enum(['fixed', 'unlimited', 'global']).optional(),
  sharedBudgetTaskId: id.nullable().optional(),
})

function normalizeBudget<T extends z.infer<typeof task>>(value: T) {
  const budgetMode = value.budgetMode ?? (value.budget === null ? 'global' : 'fixed')
  return {
    ...value,
    budgetMode,
    sharedBudgetTaskId: value.sharedBudgetTaskId ?? null,
  }
}

function validBudget(value: z.infer<typeof task>) {
  if ((value.budgetMode === 'fixed') !== (value.budget !== null)) return false
  return (
    !value.sharedBudgetTaskId ||
    (value.budgetMode === 'unlimited' && value.parentTask !== null && value.sharedBudgetTaskId !== value.taskId)
  )
}

const account = task
  .extend({
    spent: value.nullable(),
    reserved: value,
    remaining: z.number().nullable(),
    closed: z.boolean(),
    level: z.enum(['normal', 'warning', 'finishNow', 'overBudget']),
    spending: z.array(spending),
  })
  .transform(normalizeBudget)
  .refine(validBudget)
const agent = obj({ agentId: id, lastTaskId: id, spending: z.array(spending), taskIds: z.array(id) })
const meter = obj({
  provider: id.nullable(),
  window: id,
  period: id,
  unit,
  limit: amount,
  used: value,
  through: value,
  state: z.enum(['normal', 'warning', 'paused', 'confirmed']),
})
const state = obj({ paused: z.boolean(), meters: z.array(meter) })
const reference = local.extend({ requestId: id, parentId: id, parentTask: id })
export const budgetRequest = obj({
  reason: z.string().trim().min(1).max(400),
  remainingWork: z.string().trim().min(1).max(800),
})
const pending = reference.extend({
  task: z.string(),
  completed: z.string(),
  remainingWork: z.string(),
  request: budgetRequest.nullable(),
  provider: id,
  unit,
  budget: amount,
  spent: value,
  available: value,
  deadline: z.iso.datetime(),
})
const decision = reference.extend({
  actor: z.enum(['parent', 'user', 'system']),
  decision: z.enum(['grant', 'finish', 'cancel']),
  amount: amount.optional(),
  unit,
  cause: z.enum(['answer', 'timeout', 'unavailable', 'insufficient', 'stopped']),
})
export type PendingDecision = z.infer<typeof pending>
export type BudgetDecision = z.infer<typeof decision>
export type BudgetRequest = z.infer<typeof budgetRequest>
export const usageStatus = state.extend({
  pendingDecisions: z.array(pending),
  limits,
  providers: z.array(provider),
  agents: z.array(agent),
  tasks: z.array(account),
})
const notice = obj({ key: id, params: z.record(z.string(), z.union([z.string(), z.number()])) })
const alert = obj({ meter, notice })
export const usageEvents = {
  'task.started': task.transform(normalizeBudget).refine(validBudget),
  'usage.recorded': obj({
    provider: id,
    model: id,
    taskId: id.nullable(),
    agentId: id.nullable(),
    milliseconds: value,
    usd: value.nullable(),
    estimated: z.boolean(),
    measured: z.boolean(),
    input: count.optional(),
    output: count.optional(),
    cached: count.optional(),
  }),
  'usage.window': obj({ provider: id, window: reading, taskId: id.nullable(), points: value.nullable() }),
  'usage.closed': local.extend({ returned: value.nullable() }),
  'usage.granted': local.extend({ amount, unit }),
  'usage.requested': reference.extend({ request: budgetRequest }),
  'usage.decisionPending': pending,
  'usage.decided': decision,
  'usage.timeout': reference,
  'usage.limits': limits.extend({ decisionTimeoutMs: decisionTimeoutMs.default(defaultDecisionTimeoutMs) }),
  'usage.warning': alert,
  'usage.paused': alert,
  'usage.confirmed': obj({ meters: z.array(meter) }),
  'usage.state': state,
}
export const usageMethods = {
  'usage.status': { params: empty, result: usageStatus },
  'usage.task': { params: obj({ taskId: id }), result: account },
  'usage.grant': { params: obj({ taskId: id, amount, unit }), result: account },
  'usage.confirm': { params: empty, result: state },
  'limits.get': { params: empty, result: limits },
  'limits.set': { params: limits.partial().required({ revision: true }), result: limits },
}
export type PlanWindow = z.infer<typeof planWindow>
export type WindowReading = z.infer<typeof reading>
export type UsageLimits = z.infer<typeof limits>
export type UsageMeter = z.infer<typeof meter>
export type ProviderUsage = z.infer<typeof provider>
export type Spending = z.infer<typeof spending>
export type TaskUsage = z.input<typeof account>
export type TaskAccount = z.output<typeof account>
export type UsageStatus = z.infer<typeof usageStatus>
