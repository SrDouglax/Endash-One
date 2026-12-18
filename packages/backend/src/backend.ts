import { AIService } from './ai/service.js'
import { ResumeList } from './ai/resume.js'
import type { ProtectedCore } from './core/index.js'
import type { Encryption } from './core/vault.js'
import { PersistentEventBus, type EventBus } from './events.js'
import { LocalHome } from './home.js'
import { FileLogger, type Logger } from './logging.js'
import { ExtensionService } from './extensions/service.js'
import { LocalServer, type ProtocolServer, type ServerOptions } from './protocol/server.js'
import { SQLiteStore, type Store } from './store/index.js'
import manifest from '../package.json' with { type: 'json' }

export interface Backend {
  readonly url: string
  readonly core: ProtectedCore
  readonly extensions: ExtensionService
  close(): Promise<void>
}

export class LocalBackend implements Backend {
  private closing?: Promise<void>

  private constructor(
    readonly url: string,
    private readonly ai: AIService,
    readonly extensions: ExtensionService,
    private readonly store: Store,
    private readonly events: EventBus,
    private readonly server: ProtocolServer,
    private readonly log: Logger,
    private readonly resume: ResumeList,
  ) {}

  get core() { return this.ai.core }

  static async start(options: ServerOptions, encryption?: Encryption): Promise<Backend> {
    const home = new LocalHome()
    const log = new FileLogger(home)
    const store = new SQLiteStore(home)
    const events = new PersistentEventBus(store,log)
    const extensions = new ExtensionService(home, events, log)

    const registry = extensions.methods
    const server = new LocalServer(registry, events, log)
    const { version } = manifest

    registry.register('ping', () => 'pong')
    registry.register('server.info', () => {
      const { starts, startedAt, sequence } = store.state()
      return { version, starts, startedAt, sequence }
    })
    registry.register('events.subscribe', async ({ after }, session) => {
      await session.subscribe(after)
      return { sequence: store.state().sequence }
    })

    try {
      events.publish({ type: 'server.started', payload: { version } })
      const ai = new AIService(home, store, events, extensions, encryption)
      events.ready()
      await extensions.plugins.start()
      const url = await server.listen(options)
      log.info('Backend started', { url })
      const resume = new ResumeList(home)
      const interrupted = resume.take()
      if (process.env[ResumeList.FLAG] === '1') {
        delete process.env[ResumeList.FLAG]
        for (const agentId of interrupted) {
          try {
            ai.runtime.resume(agentId)
          } catch {
            log.error('Cannot resume agent after update')
          }
        }
      }
      return new LocalBackend(url, ai, extensions, store, events, server, log, resume)
    } catch (error) {
      await extensions.close()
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
      this.ai.core.limit.close()
      this.resume.save(this.ai.runtime.working())
      await this.ai.runtime.stopAll('shutdown')
      await this.ai.services.close()
      this.ai.setup.close()
      await this.extensions.close()
      this.events.publish({ type: 'server.stopped', payload: {} })
    } finally {
      await this.server.close()
      this.store.close()
    }
    this.log.info('Backend stopped')
  }
}
