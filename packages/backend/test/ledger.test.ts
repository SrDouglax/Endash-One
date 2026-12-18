import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tokenPresets, type EventDraft } from '@endash/protocol'
import { Ledger } from '../dist/ai/ledger.js'
import { UsagePolicy } from '../dist/core/limit.js'
import { MemoryBus } from './bus.ts'

const api = { id: 'api-agent', provider: 'endash.providers.openai', model: 'test-model' }
const other = { id: 'other-agent', provider: 'endash.providers.anthropic', model: 'test-model' }
const plan = { id: 'plan-agent', provider: 'endash.providers.claude', model: 'test-model' }
const catalog = { price: () => undefined }

function setup(history: EventDraft[] = []) {
  const bus = new MemoryBus(history)
  const policy = new UsagePolicy(bus as never)
  const ledger = new Ledger(bus as never, policy, catalog as never, () => [])
  return { bus, policy, ledger, [Symbol.dispose]: () => policy.close() }
}

test('recorded input and output tokens are spent and raise level notices', () => {
  using t = setup()
  const taskId = t.ledger.start(api as never, 'small')
  t.ledger.record(taskId, api, { input: 150000, output: 20000, cached: 100000 }, 10)
  const task = t.ledger.task(taskId)
  assert.equal(task.spent, 170000)
  assert.equal(task.remaining, 30000)
  assert.equal(task.level, 'warning')
  assert.equal(task.spending[0]?.tokens, 170000)
  t.ledger.record(taskId, api, { output: 40000 }, 10)
  assert.equal(t.ledger.task(taskId).spent, 210000)
  assert.equal(t.ledger.level(taskId), 'finishNow')
  const notices = t.bus.of('agent.notice').map((e) => e.payload.notice.key)
  assert.deepEqual(notices, ['usage.warning', 'usage.finishNow'])
})

test('child tokens from another API provider count against the parent budget', () => {
  using t = setup()
  const root = t.ledger.start(api as never, 'medium')
  const child = t.ledger.start(other as never, 'small', root)
  assert.equal(t.ledger.task(root).remaining, 800000)
  t.ledger.record(child, other, { input: 30000, output: 20000 }, 10)
  assert.equal(t.ledger.task(child).spent, 50000)
  assert.equal(t.ledger.task(root).spent, 50000)
  assert.equal(t.ledger.task(root).reserved, 150000)
  assert.equal(t.ledger.task(root).remaining, 800000)
})

test('plan harness children do not spend the token budget of an API parent', () => {
  using t = setup()
  const root = t.ledger.start(api as never, 'medium')
  const child = t.ledger.start(plan as never, 'small', root)
  assert.equal(t.ledger.task(child).budgetMode, 'global')
  t.ledger.record(child, plan, { input: 300000, output: 10000 }, 10)
  assert.equal(t.ledger.task(root).spent, null)
  assert.equal(t.ledger.task(root).remaining, 1000000)
  assert.equal(t.ledger.task(root).level, 'normal')
})

test('grants check unit, parent balance and the large preset cap, and close returns the rest', () => {
  using t = setup()
  const root = t.ledger.start(api as never, 'medium')
  const child = t.ledger.start(api as never, 'small', root)
  assert.throws(() => t.ledger.grant(child, 1, 'usd', root), { key: 'usage.invalidGrant' })
  assert.throws(() => t.ledger.grant(child, 900000, 'tokens', root), { key: 'usage.insufficient' })
  t.ledger.grant(child, 100000, 'tokens', root)
  assert.equal(t.ledger.task(child).budget, 300000)
  assert.equal(t.ledger.task(root).remaining, 700000)
  t.ledger.grant(root, 10000000, 'tokens')
  const big = t.ledger.start(api as never, 'large', root)
  assert.equal(t.ledger.task(big).budget, 5000000)
  assert.equal(t.ledger.available(t.ledger.task(big)), 0)
  assert.throws(() => t.ledger.grant(big, 1, 'tokens', root), { key: 'usage.invalidGrant' })
  t.ledger.record(child, api, { input: 50000, output: 0 }, 10)
  t.ledger.close(child)
  const closed = t.bus.of('usage.closed').at(-1)
  assert.equal(closed?.payload.returned, 250000)
  assert.equal(t.ledger.task(child).remaining, 0)
  assert.equal(t.ledger.task(root).reserved, 5000000)
  assert.equal(t.ledger.task(root).remaining, 11000000 - 50000 - 5000000)
})

test('old persisted events without token fields replay and recover', () => {
  const history: EventDraft[] = [
    {
      type: 'usage.limits',
      payload: {
        revision: 1,
        usd: { day: null, month: null },
        plans: [],
        presets: { usd: { small: 0.1, medium: 0.5, large: 2 }, percent: { small: 10, medium: 25, large: 50 } },
        prices: {},
      } as never,
    },
    {
      type: 'task.started',
      agentId: 'old',
      payload: { taskId: 'legacy', agentId: 'old', provider: api.provider, parentTask: null, unit: 'usd', budget: 0.5 } as never,
    },
    {
      type: 'usage.recorded',
      agentId: 'old',
      payload: {
        taskId: 'legacy',
        agentId: 'old',
        provider: api.provider,
        model: 'gpt-5',
        usd: 0.1,
        estimated: false,
        measured: true,
        milliseconds: 5,
      },
    },
  ]
  using t = setup(history)
  assert.deepEqual(t.policy.settings.presets.tokens, tokenPresets)
  const legacy = t.ledger.task('legacy')
  assert.deepEqual([legacy.unit, legacy.budgetMode, legacy.spent, legacy.closed], ['usd', 'fixed', 0.1, true])
  assert.equal(legacy.spending[0]?.tokens, 0)
  assert.equal(t.bus.of('task.stopped').length, 1)
  const fresh = t.ledger.start(api as never, 'small')
  assert.equal(t.ledger.task(fresh).unit, 'tokens')
  assert.equal(t.ledger.task(fresh).budget, 200000)
})
