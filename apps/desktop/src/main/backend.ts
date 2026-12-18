import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { safeStorage, utilityProcess, type UtilityProcess } from 'electron'
import type { MainMessage, UtilityMessage } from '@endash/backend/channel'
import type { Connection } from '@endash/protocol'

export interface Keyring {
  transform(type: 'encrypt' | 'decrypt', value: string): Promise<string>
}

export class SystemKeyring implements Keyring {
  async transform(type: 'encrypt' | 'decrypt', value: string) {
    const available = await safeStorage.isAsyncEncryptionAvailable()
    const backend = safeStorage.getSelectedStorageBackend()
    if (!available || backend === 'basic_text' || backend === 'unknown') {
      throw new Error('Secure keyring unavailable')
    }
    if (type === 'encrypt') return (await safeStorage.encryptStringAsync(value)).toString('base64')
    return (await safeStorage.decryptStringAsync(Buffer.from(value, 'base64'))).result
  }
}

export interface BackendProcess {
  readonly ready: Promise<Connection>
  stop(): Promise<void>
}

const READY_DEADLINE = 20000
const GRACE = 4000
const FINAL = 2000

export class UtilityBackend implements BackendProcess {
  readonly ready: Promise<Connection>
  private readonly child: UtilityProcess
  private readonly exited: Promise<void>
  private stopping = false
  private gone = false

  constructor(origin: string, keyring: Keyring, onFailure: () => void) {
    const token = randomBytes(32).toString('hex')
    const entry = fileURLToPath(import.meta.resolve('@endash/backend/utility'))
    this.child = utilityProcess.fork(entry, [], { serviceName: 'Endash backend' })
    this.exited = new Promise(resolve => {
      this.child.once('exit', code => {
        this.gone = true
        resolve()
        if (!this.stopping) {
          console.error(`Backend exited with code ${code}`)
          onFailure()
        }
      })
    })
    this.ready = new Promise((resolve, reject) => {
      const deadline = setTimeout(() => {
        console.error('Backend did not become ready in time')
        reject(new Error('Backend startup timed out'))
        void this.stop()
      }, READY_DEADLINE)
      void this.exited.then(() => {
        clearTimeout(deadline)
        reject(new Error('Backend exited before it was ready'))
      })
      this.child.on('message', async (message: UtilityMessage) => {
        if (message.type === 'ready') {
          clearTimeout(deadline)
          resolve({ url: message.url, token })
          return
        }
        const value = await keyring.transform(message.type, message.value).catch(() => undefined)
        if (!this.stopping && !this.gone) this.send({ type: 'storage.result', id: message.id, value })
      })
    })
    this.child.once('spawn', () => this.send({ type: 'start', port: 0, token, origin }))
  }

  private send(message: MainMessage) {
    if (this.gone) return
    try {
      this.child.postMessage(message)
    } catch (error) {
      console.error('Unable to reach the backend', error)
    }
  }

  async stop() {
    if (this.stopping) return this.settle()
    this.stopping = true
    if (this.gone) return
    this.send({ type: 'shutdown' })
    return this.settle()
  }

  private async settle() {
    const wait = (ms: number) => new Promise<boolean>(resolve => setTimeout(() => resolve(false), ms))
    const exited = this.exited.then(() => true)
    if (await Promise.race([exited, wait(GRACE)])) return
    console.error('Backend did not stop in time, killing it')
    this.child.kill()
    if (await Promise.race([exited, wait(FINAL)])) return
    console.error('Backend did not exit after kill, leaving it behind')
  }
}

export interface SupervisorEvents {
  restarted(connection: Connection): void
  failed(): void
}

const RESTART_WINDOW = 60000
const RESTART_LIMIT = 3

export class BackendSupervisor {
  private current?: UtilityBackend
  private live?: UtilityBackend
  private connection?: Connection
  private readonly restarts: number[] = []
  private stopping = false

  constructor(
    private readonly origin: string,
    private readonly keyring: Keyring,
    private readonly events: SupervisorEvents,
  ) {}

  get active(): Connection | undefined {
    return this.connection
  }

  async start(): Promise<Connection> {
    const backend = new UtilityBackend(this.origin, this.keyring, () => this.exited(backend))
    this.current = backend
    this.connection = await backend.ready
    this.live = backend
    return this.connection
  }

  async stop() {
    this.stopping = true
    await this.current?.stop()
  }

  private exited(backend: UtilityBackend) {
    if (this.stopping || backend !== this.current || backend !== this.live) return
    const now = Date.now()
    while (this.restarts.length > 0 && now - (this.restarts[0] ?? now) > RESTART_WINDOW) this.restarts.shift()
    if (this.restarts.length >= RESTART_LIMIT) {
      this.events.failed()
      return
    }
    this.restarts.push(now)
    this.start().then(connection => {
      if (!this.stopping) this.events.restarted(connection)
    }, error => {
      console.error('Backend restart failed', error)
      if (!this.stopping) this.events.failed()
    })
  }
}
