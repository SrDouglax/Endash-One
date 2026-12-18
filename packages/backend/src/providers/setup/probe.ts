import { Antigravity } from '../antigravity.js'
import { claudeWindows, codexWindows, CodexRateRead } from '../windows.js'
import type { PlanWindow } from '@endash/protocol'
import { base, bwrap, systemPath } from '../../core/sandbox.js'
import type { Providers } from '../index.js'
import { execFile } from 'node:child_process'
import { createInterface } from 'node:readline'
import { Readable, Writable } from 'node:stream'
import { ClientApp, ndJsonStream, PROTOCOL_VERSION } from '@agentclientprotocol/sdk'
import { query } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod'
import type { CatalogModel } from '@endash/protocol'
import { type Harness } from './harnesses.js'
import { model, normalize } from './models.js'

const codexPage = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      displayName: z.string(),
      inputModalities: z.array(z.string()).optional(),
      supportedReasoningEfforts: z.array(z.unknown()).optional(),
    }),
  ),
  nextCursor: z.string().nullish(),
})

export class Probe {
  constructor(
    private readonly cwd: string,
    private readonly signal: AbortSignal,
    private readonly providers: Providers,
    private readonly report: (id: string, windows: PlanWindow[]) => void,
  ) {}

  private worker(path: string, name = path.split('/').at(-1)!) {
    const args = base(true)
    args.push('--dir', this.cwd, '--chdir', this.cwd)
    return this.providers.worker(name.split('.').at(-1)!, path, [...args, '--'])
  }

  private run(path: string, args: string[], name?: Harness) {
    return new Promise<{ code: number; output: string }>((resolve, reject) => {
      execFile(
        bwrap,
        this.worker(path, name).command(args),
        {
          env: { PATH: systemPath },
          timeout: 20000,
          killSignal: 'SIGKILL',
          signal: this.signal,
          maxBuffer: 16 * 1024 * 1024,
          encoding: 'utf8',
        },
        (error, stdout, stderr) => {
          if (error && typeof error.code !== 'number') return reject(new Error('providers.probeFailed'))
          resolve({ code: Number(error?.code ?? 0), output: stdout || stderr })
        },
      )
    })
  }

  async version(path: string, name: Harness) {
    const { output, code } = await this.run(path, ['--version'], name)
    const version = output.match(/\b\d+\.\d+\.\d+(?:-[\w.-]+)?/)?.[0]
    if (!version || code) throw new Error('providers.versionFailed')
    return version
  }

  async antigravity(id: string, path: string) {
    const cli = new Antigravity(this.worker(path, 'antigravity'))
    const info = await cli.discover(id, this.signal)
    if (!this.signal.aborted && info.windows.length) this.report(id, info.windows)
    return info
  }

  async status(name: Exclude<Harness, 'antigravity'>, path: string) {
    if (name === 'claude') {
      const { output } = await this.run(path, ['auth', 'status', '--json'])
      return z.object({ loggedIn: z.boolean() }).parse(JSON.parse(output)).loggedIn
    }
    if (name === 'codex') {
      const { output, code } = await this.run(path, ['login', 'status'])
      if (!code) return true
      if (/not logged in/i.test(output)) return false
    } else {
      const { output, code } = await this.run(path, ['auth', 'list', '--pure'])
      const match = output.replace(/\x1b\[[0-9;]*m/g, '').match(/(\d+) credentials?/i)
      if (!code && match) return Number(match[1]) > 0
    }
    throw new Error('providers.statusUnknown')
  }

  async opencode(id: string, path: string) {
    const { output, code } = await this.run(path, ['models', '--verbose', '--pure'])
    if (code) throw new Error('models.unreachable')
    const models: CatalogModel[] = []
    for (const match of output.matchAll(/^([^\s]+\/[^\s]+)\r?\n(\{[\s\S]*?^\})/gm)) {
      const entry = normalize(id, JSON.parse(match[2]!), match[1])
      if (entry) models.push(entry)
    }
    return models
  }

  async claude(id: string, path: string) {
    const controller = new AbortController()
    const signal = AbortSignal.any([this.signal, AbortSignal.timeout(20000)])
    signal.addEventListener('abort', () => controller.abort(), { once: true })
    const channel = query({
      prompt: {
        async *[Symbol.asyncIterator]() {
          await new Promise<void>((resolve) =>
            controller.signal.addEventListener('abort', () => resolve(), { once: true }),
          )
        },
      },
      options: {
        cwd: this.cwd,
        pathToClaudeCodeExecutable: path,
        env: { PATH: systemPath },
        spawnClaudeCodeProcess: (o) => {
          const child = this.worker(path, 'claude').spawn(o.args, o.env, o.command)
          const stop = () => {
            child.kill('SIGKILL')
          }
          signal.addEventListener('abort', stop, { once: true })
          child.on('close', () => signal.removeEventListener('abort', stop))
          return child
        },
        abortController: controller,
        tools: [],
        strictMcpConfig: true,
        settingSources: [],
        persistSession: false,
      },
    })
    try {
      const models = await channel.supportedModels()
      const rows = await claudeWindows(channel)
      if (!signal.aborted && rows.length) this.report(id, rows)
      return models.map((m) => model(id, m.value, m.displayName, m.supportsEffort ? ['reasoning'] : []))
    } finally {
      controller.abort()
      channel.close()
    }
  }

  private child(path: string, args: string[], provider?: string) {
    const child = this.worker(path, provider).spawn(args, {}, path, true)
    const stop = () => {
      if (child.pid) {
        try {
          process.kill(-child.pid, 'SIGKILL')
        } catch {}
      }
    }
    const timeout = setTimeout(stop, 20000)
    this.signal.addEventListener('abort', stop, { once: true })
    child.on('close', () => {
      clearTimeout(timeout)
      this.signal.removeEventListener('abort', stop)
    })
    child.on('error', stop)
    return Object.assign(child, { stop })
  }

  async codex(id: string, path: string) {
    const child = this.child(path, ['app-server', '-c', 'check_for_update_on_startup=false'])
    const lines = createInterface({ input: child.stdout })
    const send = (packet: object) => child.stdin.write(JSON.stringify(packet) + '\n')
    const models: CatalogModel[] = []
    let next = 1
    const read = new CodexRateRead(send, () => send({ id: ++next, method: 'model/list', params: {} }))
    try {
      send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'endash_one', version: '0.0.0' } } })
      for await (const line of lines) {
        const packet = JSON.parse(line)
        if (packet.id === read.id || packet.method === 'account/rateLimits/updated') {
          if (packet.id === read.id && !read.pending) continue
          const windows = codexWindows(packet.result ?? packet.params)
          if (windows.length && !this.signal.aborted) this.report(id, windows)
          if (packet.id === read.id) read.finish()
          continue
        }
        if (packet.id !== next) continue
        if (packet.error) break
        let cursor
        if (next === 1) {
          send({ method: 'initialized' })
          read.start()
          continue
        } else {
          const page = codexPage.parse(packet.result)
          for (const item of page.data) {
            const caps = [...(item.inputModalities ?? [])]
            if (item.supportedReasoningEfforts?.length) caps.push('reasoning')
            models.push(model(id, item.id, item.displayName, caps))
          }
          cursor = page.nextCursor
          if (!cursor) return models
        }
        send({ id: ++next, method: 'model/list', params: { cursor } })
      }
      throw new Error('models.unreachable')
    } finally {
      read.close()
      lines.close()
      child.stop()
    }
  }

  async acp(id: string, path: string, args: string[]) {
    const child = this.child(path, args, id)
    const stream = ndJsonStream(Writable.toWeb(child.stdin), Readable.toWeb(child.stdout))
    const connection = new ClientApp().connect(stream)
    const { agent } = connection
    try {
      const init = await agent.request('initialize', { protocolVersion: PROTOCOL_VERSION, clientCapabilities: {} })
      const session = await agent.request('session/new', { cwd: this.cwd, mcpServers: [] })
      const entries: CatalogModel[] = []
      for (const config of session.configOptions ?? []) {
        if (config.category !== 'model' || config.type !== 'select') continue
        for (const item of config.options) {
          for (const row of 'options' in item ? item.options : [item]) entries.push(model(id, row.value, row.name))
        }
      }
      const legacy = z
        .object({
          models: z.object({
            availableModels: z.array(
              z.object({
                modelId: z.string(),
                name: z.string(),
              }),
            ),
          }),
        })
        .safeParse(session)
      if (!entries.length && legacy.success) {
        for (const row of legacy.data.models.availableModels) entries.push(model(id, row.modelId, row.name))
      }
      return { loggedIn: true, models: entries, version: init.agentInfo?.version }
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === -32000) {
        return { loggedIn: false, models: [] }
      }
      throw error
    } finally {
      connection.close()
      child.stop()
    }
  }
}
