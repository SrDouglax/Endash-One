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

export class UtilityBackend implements BackendProcess {
  readonly ready: Promise<Connection>
  private readonly child: UtilityProcess
  private readonly exited: Promise<void>
  private stopping = false

  constructor(origin: string, keyring: Keyring, onFailure: () => void) {
    const token = randomBytes(32).toString('hex')
    const entry = fileURLToPath(import.meta.resolve('@endash/backend/utility'))
    this.child = utilityProcess.fork(entry, [], { serviceName: 'Endash backend' })
    this.exited = new Promise(resolve => {
      this.child.once('exit', () => {
        resolve()
        if (!this.stopping) onFailure()
      })
    })
    this.ready = new Promise(resolve => {
      this.child.on('message', async (message: UtilityMessage) => {
        if (message.type === 'ready') {
          resolve({ url: message.url, token })
          return
        }
        const value = await keyring.transform(message.type, message.value).catch(() => undefined)
        if (!this.stopping) this.send({ type: 'storage.result', id: message.id, value })
      })
    })
    this.child.once('spawn', () => this.send({ type: 'start', port: 0, token, origin }))
  }

  private send(message: MainMessage) {
    this.child.postMessage(message)
  }

  async stop() {
    this.stopping = true
    this.send({ type: 'shutdown' })
    const timeout = setTimeout(() => this.child.kill(), 4000)
    await this.exited
    clearTimeout(timeout)
  }
}
