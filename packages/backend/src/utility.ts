import { LocalBackend, type Backend } from './backend.js'
import type { MainMessage, UtilityMessage } from './channel.js'
import type { Encryption } from './core/vault.js'

interface ParentPort {
  on(event: 'message', handle: (event: { data: MainMessage }) => void): void
  postMessage(message: UtilityMessage): void
}

class DesktopEncryption implements Encryption {
  private readonly pending = new Map<number, (value?: string) => void>()
  private nextId = 0

  constructor(private readonly port: ParentPort) {
    port.on('message', ({ data }) => {
      if (data.type === 'storage.result') this.pending.get(data.id)?.(data.value)
    })
  }

  encrypt(value: string) {
    return this.request('encrypt', value)
  }

  decrypt(ciphertext: string) {
    return this.request('decrypt', ciphertext)
  }

  private request(type: 'encrypt' | 'decrypt', value: string): Promise<string> {
    const id = ++this.nextId
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error('Keyring timed out'))
      }, 30000)
      this.pending.set(id, result => {
        clearTimeout(timeout)
        this.pending.delete(id)
        if (result === undefined) reject(new Error('Keyring unavailable'))
        else resolve(result)
      })
      this.port.postMessage({ type, id, value })
    })
  }
}

const { parentPort } = process as NodeJS.Process & { parentPort: ParentPort }
const encryption = new DesktopEncryption(parentPort)
let starting: Promise<Backend> | undefined

async function shutdown() {
  const backend = await starting
  await backend?.close()
  process.exit(0)
}

parentPort.on('message', ({ data }) => {
  if (data.type === 'shutdown') void shutdown()
  if (data.type === 'start' && !starting) {
    starting = LocalBackend.start(data, encryption)
    void starting.then(({ url }) => parentPort.postMessage({ type: 'ready', url }))
      .catch(() => process.exit(1))
  }
})
process.once('SIGTERM', shutdown)
process.once('SIGINT', shutdown)
