import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tokenPresets } from '@endash/protocol'
import { UsagePolicy } from '../dist/core/limit.js'
import { MemoryBus } from './bus.ts'

const api = 'endash.providers.openai'
const plan = 'endash.providers.claude'

function setup() {
  const bus = new MemoryBus()
  const policy = new UsagePolicy(bus as never)
  const spend = (usd: number) =>
    bus.publish({
      type: 'usage.recorded',
      payload: { provider: api, model: 'test-model', taskId: null, agentId: null, milliseconds: 1, usd, estimated: false, measured: true },
    })
  return { bus, policy, spend, [Symbol.dispose]: () => policy.close() }
}

test('token availability is unbounded until a global meter pauses usage', () => {
  using t = setup()
  assert.equal(t.policy.available(api, 'tokens'), Number.MAX_SAFE_INTEGER)
  t.policy.configure({ revision: 0, usd: { day: 1, month: null } })
  t.spend(2)
  assert.equal(t.policy.evaluate().paused, true)
  assert.equal(t.policy.available(api, 'tokens'), 0)
  assert.equal(t.policy.available(plan, 'percent'), 0)
})

test('money meters warn at eighty percent and report the remaining dollars', () => {
  using t = setup()
  t.policy.configure({ revision: 0, usd: { day: 1, month: 5 } })
  assert.equal(t.policy.available(api, 'usd'), 1)
  t.spend(0.25)
  assert.equal(t.policy.available(api, 'usd'), 0.75)
  assert.equal(t.bus.of('usage.warning').length, 0)
  t.spend(0.6)
  t.policy.evaluate()
  const warnings = t.bus.of('usage.warning')
  assert.equal(warnings.length, 1)
  assert.equal(warnings[0]?.payload.meter.window, 'day')
  assert.equal(t.policy.paused, false)
})

test('confirming a paused money meter resumes usage from the confirmed point', () => {
  using t = setup()
  assert.throws(() => t.policy.confirm(), { key: 'usage.notPaused' })
  t.policy.configure({ revision: 0, usd: { day: 1, month: null } })
  t.spend(1.5)
  t.policy.evaluate()
  assert.equal(t.bus.of('usage.paused').length, 1)
  const state = t.policy.confirm()
  assert.equal(state.paused, false)
  assert.equal(state.meters[0]?.through, 1.5)
  assert.equal(t.policy.available(api, 'usd'), 1)
})

test('plan percent availability uses the observed window or the rule itself', () => {
  using t = setup()
  t.policy.configure({ revision: 0, plans: [{ provider: plan, window: 'five', percent: 50 }] })
  assert.equal(t.policy.available(plan, 'percent'), 50)
  assert.equal(t.policy.observe(api, [{ id: 'five', percent: 10, minutes: 300, resetAt: null }]), false)
  t.policy.observe(plan, [{ id: 'five', percent: 10, minutes: 300, resetAt: null }])
  assert.equal(t.policy.available(plan, 'percent'), 40)
  t.policy.observe(plan, [{ id: 'five', percent: 60, minutes: 300, resetAt: null }])
  assert.equal(t.policy.paused, true)
  assert.equal(t.policy.available(plan, 'percent'), 0)
})

test('configure rejects API providers in plan rules and keeps token presets', () => {
  using t = setup()
  assert.throws(
    () => t.policy.configure({ revision: 0, plans: [{ provider: api, window: 'five', percent: 10 }] }),
    { key: 'usage.invalidProvider' },
  )
  assert.throws(() => t.policy.configure({ revision: 5, usd: { day: 1, month: null } }), { key: 'settings.conflict' })
  const next = t.policy.configure({ revision: 0, usd: { day: 3, month: null } })
  assert.equal(next.revision, 1)
  assert.deepEqual(next.presets.tokens, tokenPresets)
})
