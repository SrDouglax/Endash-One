import { BaseCore, type ProtectedCore } from './core/index.js'
import { EncryptedVault, type Encryption } from './core/vault.js'
import { PersistentEventBus, type EventBus } from './events.js'
import { LocalHome } from './home.js'
import { FileLogger, type Logger } from './logging.js'
import { Registry } from './protocol/registry.js'
import { LocalServer, type ProtocolServer, type ServerOptions } from './protocol/server.js'
import { SQLiteStore, type Store } from './store/index.js'
import manifest from '../package.json' with { type: 'json' }

export interface Backend {
  readonly url: string
  readonly core: ProtectedCore
  close(): Promise<void>
}

export class LocalBackend implements Backend {
  private closing?: Promise<void>

  private constructor(
    readonly url: string,
    readonly core: ProtectedCore,
    private readonly store: Store,
    private readonly events: EventBus,
    private readonly server: ProtocolServer,
    private readonly log: Logger,
  ) {}

  static async start(options: ServerOptions, encryption?: Encryption): Promise<Backend> {
    const home = new LocalHome()
    const log = new FileLogger(home)
    const store = new SQLiteStore(home)
    const core = new BaseCore(new EncryptedVault(store.credentials, encryption))
    const events = new PersistentEventBus(store)
    const registry = new Registry()
    const server = new LocalServer(registry, events, log)
    const { version } = manifest

    registry.register('ping', () => 'pong')
    registry.register('server.info', () => {
      const { starts, startedAt, sequence } = store.state()
      return { version, starts, startedAt, sequence }
    })
    registry.register('events.subscribe', ({ after }, session) => {
      session.subscribe(after)
      return { sequence: store.state().sequence }
    })

    try {
      const url = await server.listen(options)
      events.publish({ type: 'server.started', payload: { version } })
      log.info('Backend started', { url })
      return new LocalBackend(url, core, store, events, server, log)
    } catch (error) {
      await server.close()
      store.close()
      log.error('Backend startup failed')
      throw error
    }
  }

  close() {
    return this.closing ??= this.shutdown()
  }

  private async shutdown() {
    try {
      this.events.publish({ type: 'server.stopped', payload: {} })
    } finally {
      await this.server.close()
      this.store.close()
    }
    this.log.info('Backend stopped')
  }
}
