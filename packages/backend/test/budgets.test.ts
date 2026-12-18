import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Preset, TaskAccount } from '@endash/protocol'
import { TaskBudgets } from '../dist/ai/budgets.js'
import { budgetDefaults } from '../dist/core/usage.js'

const api = 'endash.providers.openai'
const other = 'endash.providers.anthropic'
const plan = 'endash.providers.claude'
const settings = { ...budgetDefaults(), prices: {} }

function setup() {
  const accounts = new Map<string, TaskAccount>()
  const budgets = new TaskBudgets((id) => {
    const task = accounts.get(id)
    if (!task) throw new Error('unknown ' + id)
    return task
  })
  const start = (taskId: string, provider: string, preset: Preset | undefined, parentTask: string | null = null) => {
    const allocation = budgets.allocate(provider, preset, parentTask, settings)
    const task: TaskAccount = {
      agentId: 'agent-' + taskId,
      taskId,
      provider,
      parentTask,
      ...allocation,
      spent: null,
      reserved: 0,
      remaining: allocation.budget,
      closed: false,
      level: 'normal',
      spending: [],
    }
    accounts.set(taskId, task)
    budgets.syncParent(task)
    return task
  }
  const spend = (task: TaskAccount, amount: number) => {
    task.spent = (task.spent ?? 0) + amount
    budgets.update(task)
  }
  return { budgets, start, spend }
}

test('API providers budget in tokens and plan harnesses in percent', () => {
  const { start } = setup()
  const tokens = start('api', api, 'small')
  assert.equal(tokens.unit, 'tokens')
  assert.equal(tokens.budgetMode, 'fixed')
  assert.equal(tokens.budget, 200000)
  const percent = start('plan', plan, 'medium')
  assert.equal(percent.unit, 'percent')
  assert.equal(percent.budget, 25)
  const global = start('global', api, undefined)
  assert.deepEqual([global.budgetMode, global.budget, global.sharedBudgetTaskId], ['global', null, null])
})

test('a fixed child is capped by the remaining tokens of a parent on any API provider', () => {
  const { start, spend } = setup()
  const root = start('root', api, 'medium')
  spend(root, 900000)
  const child = start('child', other, 'large', 'root')
  assert.equal(child.unit, 'tokens')
  assert.equal(child.budget, 100000)
  assert.equal(root.reserved, 100000)
  assert.equal(root.remaining, 0)
  const planChild = start('plan', plan, 'small', 'root')
  assert.deepEqual([planChild.unit, planChild.budgetMode, planChild.budget], ['percent', 'global', null])
  assert.throws(() => start('late', api, 'small', 'root'), { key: 'usage.insufficient' })
})

test('unlimited children share the nearest fixed owner and follow its balance', () => {
  const { start, spend } = setup()
  const root = start('root', api, 'small')
  const sharer = start('sharer', api, 'unlimited', 'root')
  assert.deepEqual([sharer.budgetMode, sharer.budget, sharer.sharedBudgetTaskId], ['unlimited', null, 'root'])
  assert.equal(sharer.remaining, 200000)
  const nested = start('nested', other, 'unlimited', 'sharer')
  assert.equal(nested.sharedBudgetTaskId, 'root')
  const fixed = start('fixed', api, 'small', 'sharer')
  assert.equal(fixed.budget, 200000)
  assert.equal(root.reserved, 200000)
  assert.equal(sharer.remaining, 0)
  spend(root, 190000)
  assert.equal(root.level, 'warning')
  assert.equal(nested.level, 'warning')
  assert.equal(nested.remaining, root.remaining)
  const loose = start('loose', api, 'unlimited', null)
  assert.deepEqual([loose.budgetMode, loose.sharedBudgetTaskId], ['unlimited', null])
})

test('closing a fixed child releases its unspent reservation to the owner', () => {
  const { start, spend, budgets } = setup()
  const root = start('root', api, 'medium')
  const child = start('child', api, 'small', 'root')
  assert.equal(root.remaining, 800000)
  spend(child, 50000)
  spend(root, 50000)
  assert.equal(root.reserved, 150000)
  assert.equal(root.remaining, 800000)
  child.closed = true
  budgets.syncParent(child)
  assert.equal(root.reserved, 0)
  assert.equal(root.remaining, 950000)
  root.closed = true
  assert.throws(() => start('after', api, 'small', 'root'), { key: 'usage.heavyActionBlocked' })
})

test('levels move from warning to finish now to over budget past five percent', () => {
  const { start, spend } = setup()
  const task = start('root', api, 'small')
  spend(task, 159999)
  assert.equal(task.level, 'normal')
  spend(task, 1)
  assert.equal(task.level, 'warning')
  spend(task, 40000)
  assert.equal(task.level, 'finishNow')
  spend(task, 10000)
  assert.equal(task.level, 'finishNow')
  spend(task, 1)
  assert.equal(task.level, 'overBudget')
  assert.throws(() => start('child', api, 'small', 'root'), { key: 'usage.heavyActionBlocked' })
})
