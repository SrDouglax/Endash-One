import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tokenPresets, usageEvents, usageMethods } from '@endash/protocol'

const limits = {
  revision: 0,
  usd: { day: null, month: null },
  plans: [],
  presets: { usd: { small: 0.1, medium: 0.5, large: 2 }, percent: { small: 10, medium: 25, large: 50 } },
  prices: {},
}
const account = {
  agentId: 'agent',
  taskId: 'task',
  parentTask: 'parent',
  provider: 'endash.providers.openai',
  unit: 'tokens',
  budget: 200000,
  spent: null,
  reserved: 0,
  remaining: 200000,
  closed: false,
  level: 'normal',
  spending: [],
}

test('stored limits without token presets get the defaults and keep their order rule', () => {
  const parsed = usageEvents['usage.limits'].parse(limits)
  assert.deepEqual(parsed.presets.tokens, tokenPresets)
  assert.equal(parsed.decisionTimeoutMs, 30000)
  const custom = { ...limits.presets, tokens: { small: 10, medium: 20, large: 30 } }
  assert.deepEqual(usageEvents['usage.limits'].parse({ ...limits, presets: custom }).presets.tokens, custom.tokens)
  const unordered = { ...limits.presets, tokens: { small: 30, medium: 20, large: 10 } }
  assert.equal(usageEvents['usage.limits'].safeParse({ ...limits, presets: unordered }).success, false)
  const zero = { ...limits.presets, tokens: { small: 0, medium: 20, large: 30 } }
  assert.equal(usageEvents['usage.limits'].safeParse({ ...limits, presets: zero }).success, false)
})

test('spending rows from before token budgets default tokens to zero', () => {
  const row = { provider: 'endash.providers.openai', turns: 1, milliseconds: 5, unmeasuredTurns: 0, usd: 0.1, estimated: false, percent: {} }
  const parsed = usageMethods['usage.task'].result.parse({ ...account, spending: [row] })
  assert.equal(parsed.spending[0]?.tokens, 0)
  const negative = { ...row, tokens: -1 }
  assert.equal(usageMethods['usage.task'].result.safeParse({ ...account, spending: [negative] }).success, false)
})

test('legacy task starts infer the budget mode and accept the tokens unit', () => {
  const start = usageEvents['task.started']
  const base = { agentId: 'agent', taskId: 'task', parentTask: null, provider: 'endash.providers.openai' }
  const fixed = start.parse({ ...base, unit: 'usd', budget: 0.5 })
  assert.deepEqual([fixed.budgetMode, fixed.sharedBudgetTaskId], ['fixed', null])
  const global = start.parse({ ...base, unit: null, budget: null })
  assert.equal(global.budgetMode, 'global')
  assert.equal(start.parse({ ...base, unit: 'tokens', budget: 200000 }).unit, 'tokens')
  assert.equal(start.safeParse({ ...base, unit: 'credits', budget: 1 }).success, false)
})

test('budgets must match their mode and only unlimited children may share', () => {
  const result = usageMethods['usage.task'].result
  assert.equal(result.safeParse({ ...account, budgetMode: 'fixed', budget: null, remaining: null }).success, false)
  assert.equal(result.safeParse({ ...account, budgetMode: 'global' }).success, false)
  const sharer = { ...account, budget: null, remaining: null, budgetMode: 'unlimited' }
  assert.equal(result.safeParse({ ...sharer, sharedBudgetTaskId: 'parent' }).success, true)
  assert.equal(result.safeParse({ ...sharer, sharedBudgetTaskId: 'task' }).success, false)
  assert.equal(result.safeParse({ ...sharer, parentTask: null, sharedBudgetTaskId: 'parent' }).success, false)
  assert.equal(result.safeParse({ ...account, sharedBudgetTaskId: 'parent' }).success, false)
})

test('grants and closings accept tokens with positive amounts and nonnegative returns', () => {
  const grant = usageMethods['usage.grant'].params
  assert.equal(grant.safeParse({ taskId: 'task', amount: 100000, unit: 'tokens' }).success, true)
  assert.equal(grant.safeParse({ taskId: 'task', amount: 0, unit: 'tokens' }).success, false)
  const granted = usageEvents['usage.granted']
  assert.equal(granted.safeParse({ agentId: 'agent', taskId: 'task', amount: 5, unit: 'tokens' }).success, true)
  const closed = usageEvents['usage.closed']
  assert.equal(closed.safeParse({ agentId: 'agent', taskId: 'task', returned: 150000 }).success, true)
  assert.equal(closed.safeParse({ agentId: 'agent', taskId: 'task', returned: -1 }).success, false)
  assert.equal(closed.safeParse({ agentId: 'agent', taskId: 'task', returned: null }).success, true)
})
