import { test } from 'node:test'
import assert from 'node:assert/strict'
import { z } from 'zod'

const { bridge } = await import('../dist/mcp/bridge.js')
const { ExtensionRegistry } = await import('../dist/extensions/registry.js')

function tool(id: string, invoke: (input: Record<string, unknown>) => Promise<unknown>, owner = 'endash.tools') {
  return {
    owner,
    id: owner + '.' + id,
    declaration: { kind: 'tool', id, description: id + ' tool', input: {} },
    parameters: z.strictObject({ value: z.string().optional() }),
    invoke,
  }
}

function registry() {
  const extensions = new ExtensionRegistry(() => true)
  extensions.add('tool', tool('remember', async (input) => ({ saved: input.value })))
  extensions.add('tool', tool('connect', async () => {
    throw new Error('agent.notChild')
  }))
  extensions.add('tool', tool('skills', async (input) => z.strictObject({ value: z.string() }).parse(input)))
  extensions.add('tool', tool('shell', async () => 'ran'))
  extensions.add('tool', tool('budgetdecision', async () => true))
  extensions.add('tool', tool('remember', async () => 'foreign', 'other.plugin'))
  return extensions
}

function context(overrides: Record<string, unknown> = {}) {
  return { readOnly: false, wait: async () => {}, ...overrides }
}

async function rpc(server: { url: string; token: string }, method: string, params: object = {}, headers: Record<string, string> = {}) {
  const response = await fetch(server.url, {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + server.token,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...headers,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
  return { status: response.status, body: response.status === 200 ? await response.json() : null }
}

test('rejects requests without the exact bearer token, with an origin, or on another path', async (t) => {
  const server = await bridge(context(), registry())
  t.after(() => server.close())
  const half = server.token.slice(0, 32)
  for (const authorization of ['', 'Bearer ' + half, 'bearer ' + server.token, 'Bearer ' + server.token + 'x', server.token]) {
    const { status } = await rpc(server, 'tools/list', {}, { authorization })
    assert.equal(status, 403)
  }
  assert.equal((await rpc(server, 'tools/list', {}, { origin: 'http://127.0.0.1' })).status, 403)
  const other = await fetch(server.url.replace('/mcp', '/other'), { headers: { authorization: 'Bearer ' + server.token } })
  assert.equal(other.status, 403)
  assert.ok(server.url.startsWith('http://127.0.0.1:'))
  assert.match(server.token, /^[0-9a-f]{64}$/)
})

test('lists only allowed Endash tools for the context', async (t) => {
  const plain = await bridge(context(), registry())
  const workspace = await bridge(context(), registry(), true)
  const readOnly = await bridge(context({ readOnly: true }), registry(), true)
  const deciding = await bridge(context({ decideBudget: () => true }), registry(), true)
  t.after(() => [plain, workspace, readOnly, deciding].forEach((server) => server.close()))
  const names = async (server: { url: string; token: string }) =>
    (await rpc(server, 'tools/list')).body.result.tools.map((item: { name: string }) => item.name).sort()
  assert.deepEqual(await names(plain), ['connect', 'remember', 'skills'])
  assert.deepEqual(await names(workspace), ['connect', 'remember', 'shell', 'skills'])
  assert.deepEqual(await names(readOnly), [])
  assert.deepEqual(await names(deciding), ['budgetdecision'])
})

test('returns a tool result as text', async (t) => {
  const server = await bridge(context(), registry())
  t.after(() => server.close())
  const { body } = await rpc(server, 'tools/call', { name: 'remember', arguments: { value: 'fact' } })
  assert.deepEqual(body.result, { content: [{ type: 'text', text: JSON.stringify({ saved: 'fact' }) }] })
})

test('returns isError with the reason when a tool fails', async (t) => {
  const server = await bridge(context(), registry())
  t.after(() => server.close())
  const failed = await rpc(server, 'tools/call', { name: 'connect', arguments: { from: 'a', to: 'b' } })
  assert.equal(failed.body.result.isError, true)
  assert.equal(failed.body.result.content[0].text, 'connect failed: agent.notChild')
  const invalid = await rpc(server, 'tools/call', { name: 'skills', arguments: {} })
  assert.equal(invalid.body.result.isError, true)
  assert.match(invalid.body.result.content[0].text, /^skills failed: Invalid arguments: value /)
})

test('refuses tools outside the allowed set', async (t) => {
  const server = await bridge(context(), registry())
  t.after(() => server.close())
  for (const name of ['shell', 'budgetdecision', 'missing']) {
    const { body } = await rpc(server, 'tools/call', { name, arguments: {} })
    assert.notEqual(body.result?.content?.[0]?.text, '"ran"')
    assert.ok(body.error || body.result?.isError, name)
  }
})
