import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.HOME = mkdtempSync(join(tmpdir(), 'endash-tools-'))

const { BuiltinTools } = await import('../dist/ai/tools.js')
const { ExtensionRegistry } = await import('../dist/extensions/registry.js')

function setup() {
  const registry = new ExtensionRegistry(() => true)
  const home = { app: join(process.env.HOME!, 'app') }
  new BuiltinTools(home, {}, { workspaces: {}, memory: {}, context: {} }, () => {}).activate(registry)
  const skill = (id: string, enabled: boolean) => ({
    owner: 'files',
    id,
    declaration: { kind: 'skill', id, folder: id },
    skill: { id, name: id, description: id + ' skill', source: 'endash', enabled, removable: true, content: id + ' body' },
  })
  registry.add('skill', skill('endash.on', true))
  registry.add('skill', skill('endash.off', false))
  return registry
}

function context(overrides: Record<string, unknown> = {}) {
  const links: [string, string][] = []
  const ctx = {
    agent: { id: 'parent', folder: process.env.HOME },
    readOnly: false,
    overBudget: () => false,
    link: (from: string, to: string) => void links.push([from, to]),
    ...overrides,
  }
  return { ctx, links }
}

function invoke(registry: InstanceType<typeof ExtensionRegistry>, name: string, input: object, ctx: object) {
  return registry.get('tool', 'endash.tools.' + name)!.invoke(input, undefined, ctx)
}

test('connect links the two named children', async () => {
  const registry = setup()
  const { ctx, links } = context()
  assert.equal(await invoke(registry, 'connect', { from: 'child-a', to: 'child-b' }, ctx), true)
  assert.deepEqual(links, [['child-a', 'child-b']])
})

test('connect surfaces the runtime rejection for agents that are not children', async () => {
  const registry = setup()
  const { ctx } = context({
    link: () => {
      throw Object.assign(new Error('agent.notChild'), { key: 'agent.notChild' })
    },
  })
  await assert.rejects(invoke(registry, 'connect', { from: 'child-a', to: 'stranger' }, ctx), { key: 'agent.notChild' })
})

test('connect rejects invalid input and read-only callers before linking', async () => {
  const registry = setup()
  const { ctx, links } = context()
  for (const input of [{ from: 'child-a' }, { from: '', to: 'child-b' }, { from: 'a', to: 'b', extra: true }]) {
    await assert.rejects(invoke(registry, 'connect', input, ctx))
  }
  const readOnly = context({ readOnly: true })
  await assert.rejects(invoke(registry, 'connect', { from: 'a', to: 'b' }, readOnly.ctx), { key: 'permissions.denied' })
  await assert.rejects(invoke(registry, 'connect', { from: 'a', to: 'b' }, undefined as unknown as object), {
    key: 'permissions.denied',
  })
  assert.deepEqual(links, [])
  assert.deepEqual(readOnly.links, [])
})

test('skills lists only enabled skills without content or management flags', async () => {
  const registry = setup()
  const { ctx } = context()
  assert.deepEqual(await invoke(registry, 'skills', {}, ctx), [
    { id: 'endash.on', name: 'endash.on', description: 'endash.on skill', source: 'endash' },
  ])
})

test('skill reads enabled skills and refuses disabled or unknown ones', async () => {
  const registry = setup()
  const { ctx } = context()
  assert.equal(await invoke(registry, 'skill', { id: 'endash.on' }, ctx), 'endash.on body')
  await assert.rejects(invoke(registry, 'skill', { id: 'endash.off' }, ctx), { key: 'skills.unknown' })
  await assert.rejects(invoke(registry, 'skill', { id: 'endash.missing' }, ctx), { key: 'skills.unknown' })
})
