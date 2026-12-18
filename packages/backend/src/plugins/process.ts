import { fork, type ChildProcess } from 'node:child_process'
import { operations, type Json } from '@endash/plugin-sdk'
import { response, type Request, type Effect } from './channel.js'
import { readAsset, type Package } from './files.js'

export interface PluginProcess {
  readonly pid?: number
  start(pkg: Package, data: Record<string, Json>): Promise<void>
  invoke(handler: string, input: Json): Promise<Json>
  stop(): Promise<void>
}

export class HostProcess implements PluginProcess {
  private readonly child: ChildProcess
  private readonly pending = new Map<number, (value?: Json) => void>()
  private readonly exited: Promise<void>
  private stopping = false
  private next = 0

  constructor(onEffect: (effect: Effect) => void, onCrash: () => void) {
    this.child = fork(new URL('./host.js', import.meta.url), [], {
      env: { ELECTRON_RUN_AS_NODE: '1' },
      execArgv: ['--max-old-space-size=96'],
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    })
    this.child.on('error', () => this.child.kill('SIGKILL'))
    this.child.on('message', raw => {
      if (this.stopping) return
      try {
        const message = response.parse(raw)
        if ('id' in message) {
          this.pending.get(message.id)?.(message.type === 'result' ? message.value : undefined)
        } else onEffect(message)
      } catch {
        this.child.kill('SIGKILL')
      }
    })
    this.exited = new Promise(resolve => {
      this.child.once('close', () => {
        for (const reject of this.pending.values()) reject()
        resolve()
        if (!this.stopping) onCrash()
      })
    })
  }

  get pid() {
    return this.child.pid
  }

  async start({ root, manifest }: Package, data: Record<string, Json>) {
    const source = manifest.backend ? readAsset(root, manifest.backend) : 'export default {}'
    const handlers = await this.call({ id: ++this.next, type: 'start', manifest, source, data })
    for (const c of manifest.contributions) {
      if (Object.hasOwn(operations, c.kind) && (!Array.isArray(handlers) || !handlers.includes(c.id))) {
        throw new Error('Missing contribution handler')
      }
    }
  }

  invoke(handler: string, input: Json) {
    return this.call({ id: ++this.next, type: 'invoke', handler, input })
  }

  private call(message: Request): Promise<Json> {
    if (!this.child.connected || this.stopping) return Promise.reject(new Error('Plugin offline'))
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => this.child.kill('SIGKILL'), 5000)
      this.pending.set(message.id, value => {
        clearTimeout(timeout)
        this.pending.delete(message.id)
        if (value === undefined) reject(new Error('Plugin request failed'))
        else resolve(value)
      })
      this.child.send(message)
    })
  }

  stop() {
    this.stopping = true
    this.child.kill()
    return this.exited
  }
}
