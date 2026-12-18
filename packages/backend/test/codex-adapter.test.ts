import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PassThrough, Writable } from 'node:stream'

const { codex } = await import('../dist/providers/codex.js')

type Packet = { id?: number | string; method?: string; params?: Record<string, unknown>; result?: unknown; error?: unknown }

function worker(script: (packet: Packet, push: (packet: Packet) => void) => void) {
  const sent: Packet[] = []
  const spawned: { args: string[]; env: Record<string, string> }[] = []
  const stdout = new PassThrough()
  const push = (packet: Packet) => void setImmediate(() => stdout.writableEnded || stdout.write(JSON.stringify(packet) + '\n'))
  const stdin = new Writable({
    write(chunk, _, done) {
      for (const line of String(chunk).split('\n').filter(Boolean)) {
        const packet = JSON.parse(line) as Packet
        sent.push(packet)
        script(packet, push)
      }
      done()
    },
  })
  const fake = {
    spawn(args: string[], env: Record<string, string>) {
      spawned.push({ args, env })
      return { stdin, stdout, stderr: new PassThrough(), kill: () => void stdout.end() }
    },
  }
  return { fake, sent, spawned, push }
}

function context() {
  const deltas: string[] = []
  return {
    deltas,
    ctx: {
      agent: { id: 'agent', folder: '/work/project', mode: 'read', model: 'gpt-test' },
      signal: new AbortController().signal,
      readOnly: false,
      files: [],
      wait: async () => {},
      delta: (text: string) => void deltas.push(text),
      activity: () => {},
      authorize: async () => false,
      reportWindows: () => {},
      reportUsage: () => {},
    },
  }
}

const mcp = { url: 'http://127.0.0.1:1/mcp', token: 'secret-token' }

function elicitations(names: unknown[]) {
  return worker((packet, push) => {
    if (packet.method !== 'initialize') return
    names.forEach((serverName, index) =>
      push({ id: 100 + index, method: 'mcpServer/elicitation/request', params: { serverName, message: 'Allow?' } }),
    )
    push({ method: 'turn/completed', params: { turn: { id: 'turn', status: 'completed' } } })
  })
}

function replies(sent: Packet[]) {
  return sent.filter((packet) => typeof packet.id === 'number' && packet.id >= 100 && !packet.method)
}

test('accepts an elicitation from the endash server', async () => {
  const { fake, sent } = elicitations(['endash'])
  const { ctx } = context()
  await codex(ctx, 'hello', fake, mcp, false)
  assert.deepEqual(replies(sent), [{ id: 100, result: { action: 'accept', content: {} } }])
})

test('declines elicitations from any other or look-alike server name', async () => {
  const names = ['github', 'Endash', 'endash ', ' endash', 'endash.tools', 'endash-mcp', '', null, undefined, ['endash'], { name: 'endash' }]
  const { fake, sent } = elicitations(names)
  const { ctx } = context()
  await codex(ctx, 'hello', fake, mcp, false)
  const answers = replies(sent)
  assert.equal(answers.length, names.length)
  for (const answer of answers) assert.deepEqual(answer.result, { action: 'decline', content: null })
})

test('declines file changes and refuses unknown server requests', async () => {
  const { fake, sent } = worker((packet, push) => {
    if (packet.method !== 'initialize') return
    push({ id: 100, method: 'item/fileChange/requestApproval', params: {} })
    push({ id: 101, method: 'item/tool/call', params: { tool: 'anything' } })
    push({ id: 102, method: 'item/commandExecution/requestApproval', params: { command: 'ls', cwd: '/work/project' } })
    push({ method: 'turn/completed', params: { turn: { id: 'turn', status: 'completed' } } })
  })
  const { ctx } = context()
  const original = process.stderr.write
  process.stderr.write = () => true
  try {
    await codex(ctx, 'hello', fake, mcp, false)
  } finally {
    process.stderr.write = original
  }
  assert.deepEqual(replies(sent), [
    { id: 100, result: { decision: 'decline' } },
    { id: 101, error: { code: -32601, message: 'permissions.denied' } },
    { id: 102, result: { decision: 'decline' } },
  ])
})

test('starts a thread with only the endash server and multi agent features off', async () => {
  const { fake, sent, spawned } = worker((packet, push) => {
    if (packet.method === 'initialize') push({ id: 1, result: {} })
    if (packet.method === 'account/rateLimits/read') push({ id: packet.id, result: {} })
    if (packet.method === 'thread/start') push({ id: 2, result: { thread: { id: 'thread-1' } } })
    if (packet.method === 'turn/start') {
      push({ id: 3, result: { turn: { id: 'turn-1' } } })
      push({ method: 'item/agentMessage/delta', params: { delta: 'Hi' } })
      push({ method: 'item/completed', params: { item: { type: 'agentMessage', id: 'm1', text: 'Hi there' } } })
      push({ method: 'turn/completed', params: { turn: { id: 'turn-1', status: 'completed' } } })
    }
  })
  const { ctx, deltas } = context()
  const answer = await codex(ctx, 'hello', fake, mcp, true)
  assert.deepEqual(spawned, [{ args: ['app-server'], env: { ENDASH_MCP_TOKEN: 'secret-token' } }])
  const thread = sent.find((packet) => packet.method === 'thread/start')!.params as {
    config: { features: Record<string, boolean>; mcp_servers: Record<string, Record<string, unknown>>; projects: object }
    sandbox: string
    approvalPolicy: string
  }
  assert.equal(thread.config.features.multi_agent, false)
  assert.equal(thread.config.features.multi_agent_v2, false)
  assert.equal(thread.config.features.shell_tool, false)
  assert.deepEqual(Object.keys(thread.config.mcp_servers), ['endash'])
  assert.equal(thread.config.mcp_servers.endash!.url, mcp.url)
  assert.equal(thread.config.mcp_servers.endash!.bearer_token_env_var, 'ENDASH_MCP_TOKEN')
  assert.equal(JSON.stringify(sent).includes(mcp.token), false)
  assert.deepEqual(thread.config.projects, { '/work/project': { trust_level: 'untrusted' } })
  assert.equal(thread.sandbox, 'read-only')
  assert.equal(thread.approvalPolicy, 'on-request')
  assert.equal(answer.content, 'Hi there')
  assert.deepEqual(deltas, ['Hi'])
})

test('fails when the turn does not complete', async () => {
  const { fake } = worker((packet, push) => {
    if (packet.method === 'initialize') push({ method: 'turn/completed', params: { turn: { id: 'turn', status: 'failed' } } })
  })
  const { ctx } = context()
  await assert.rejects(codex(ctx, 'hello', fake, mcp, false), { key: 'providers.codexFailed' })
})
