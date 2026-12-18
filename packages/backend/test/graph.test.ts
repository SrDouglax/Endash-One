import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Graph, within } from '../dist/ai/graph.js'
import { MemoryBus } from './bus.ts'

function setup() {
  const bus = new MemoryBus()
  const graph = new Graph(bus as never)
  return { bus, graph }
}

test('links are undirected and can be removed from either side', () => {
  const { graph } = setup()
  const a = graph.create({ parent: 'main' })
  const b = graph.create({ parent: 'main' })
  assert.equal(graph.connected(a.id, b.id), false)
  graph.link({ from: a.id, to: b.id }, true)
  graph.link({ from: b.id, to: a.id }, true)
  assert.equal(graph.connected(b.id, a.id), true)
  assert.equal(graph.list().links.length, 1)
  graph.link({ from: b.id, to: a.id }, false)
  assert.equal(graph.connected(a.id, b.id), false)
  assert.equal(graph.list().links.length, 0)
})

test('self links and unknown agents are rejected without events', () => {
  const { bus, graph } = setup()
  const a = graph.create({ parent: 'main' })
  const before = bus.events.length
  assert.throws(() => graph.link({ from: a.id, to: a.id }, true), { key: 'agent.selfConnection' })
  assert.throws(() => graph.link({ from: a.id, to: 'missing' }, true), { key: 'agent.unknown' })
  assert.equal(bus.events.length, before)
})

test('deleting an agent drops its links', () => {
  const { graph } = setup()
  const a = graph.create({ parent: 'main' })
  const b = graph.create({ parent: 'main' })
  const c = graph.create({ parent: 'main' })
  graph.link({ from: a.id, to: b.id }, true)
  graph.link({ from: b.id, to: c.id }, true)
  graph.delete(b.id)
  assert.equal(graph.connected(a.id, b.id), false)
  assert.equal(graph.list().links.length, 0)
})

test('children cannot exceed the depth, mode or folder of their parent', () => {
  const { graph } = setup()
  const main = graph.get('main')
  const child = graph.create({ parent: 'main' })
  assert.deepEqual([child.depth, child.mode, child.folder], [main.depth - 1, main.mode, main.folder])
  assert.throws(() => graph.create({ parent: 'main', depth: main.depth }), { key: 'agent.depthExceeded' })
  assert.throws(() => graph.create({ parent: 'main', depth: -1 }), { key: 'agent.depthExceeded' })
  assert.throws(() => graph.create({ parent: 'main', mode: 'full' }), { key: 'permissions.parentCap' })
  assert.throws(() => graph.create({ parent: 'main', folder: '/' }), { key: 'agent.folderOutsideParent' })
  assert.throws(() => graph.create({ parent: 'main', folder: 'missing-folder-for-test' }), { key: 'agent.invalidFolder' })
  assert.equal(within('/a/b', '/a/b'), true)
  assert.equal(within('/a/b', '/a/b/..c'), true)
  assert.equal(within('/a/b', '/a/bc'), false)
  assert.equal(within('/a/b', '/a'), false)
})

test('tightening a parent cascades depth and mode to its children', () => {
  const { graph } = setup()
  const child = graph.create({ parent: 'main' })
  const grandchild = graph.create({ parent: child.id })
  graph.update({ agentId: 'main', revision: 0, mode: 'ask', depth: 2 })
  assert.deepEqual([graph.get(child.id).mode, graph.get(child.id).depth], ['ask', 1])
  assert.deepEqual([graph.get(grandchild.id).mode, graph.get(grandchild.id).depth], ['ask', 0])
  assert.throws(() => graph.update({ agentId: 'main', revision: 1, depth: 1 }), { key: 'agent.depthExceeded' })
})

test('a parent can name its child instead of giving its id', () => {
  const { graph } = setup()
  const judge = graph.create({ parent: 'main', profile: { name: 'Juiz', preset: 'medium' } })
  graph.create({ parent: 'main', profile: { name: 'Anjo', preset: 'medium' } })
  const other = graph.create({ parent: 'main' })
  graph.create({ parent: other.id, profile: { name: 'Juiz', preset: 'medium' } })
  assert.equal(graph.child('main', 'juiz '), judge.id)
  assert.equal(graph.child('main', judge.id), judge.id)
  assert.equal(graph.child('main', 'Demônio'), 'Demônio')
})
