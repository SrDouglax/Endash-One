import type { BackendEvent, EventDraft } from '@endash/protocol'
import type { Store } from './store/index.js'
import type { Logger } from './logging.js'
import { scrub } from './privacy.js'

type Listener = (event: BackendEvent) => void

export interface EventBus {
  publishMany(drafts: EventDraft[], apply?: () => void): void
  publish(draft: EventDraft): BackendEvent
  subscribe(after: number, receive: Listener): () => void
  stream(after: number, receive: Listener): { backlog(): Iterable<BackendEvent>; close(): void }
}

export function sanitized<T extends EventDraft>(draft: T): T {
  switch (draft.type) {
    case 'agent.message':
    case 'agent.delta':
    case 'agent.notice':
    case 'agent.suggestion':
    case 'agent.asked':
    case 'agent.consulted':
    case 'task.completed':
    case 'task.failed':
    case 'approval.requested':
    case 'extension.event':
    case 'provider.setup':
    case 'context.compacted':
      return JSON.parse(
        JSON.stringify(draft, (key, value) => {
          if (typeof value !== 'string' || ['type', 'key', 'agentId', 'taskId', 'id'].includes(key)) return value
          if (key === 'content' && draft.type === 'agent.message' && draft.payload.role === 'tool') {
            try {
              return JSON.stringify(JSON.parse(value), (field, item) =>
                /password|secret|token|api[_-]?key/i.test(field)
                  ? '[redacted]'
                  : typeof item === 'string'
                    ? scrub(item)
                    : item,
              )
            } catch {
              return scrub(value)
            }
          }
          return scrub(value)
        }),
      )
    default:
      return draft
  }
}

export class PersistentEventBus implements EventBus {
  private readonly listeners = new Set<Listener>()
  private startup?: BackendEvent[]
  private readonly queue: BackendEvent[] = []

  constructor(
    private readonly store: Store,
    private readonly log: Logger,
  ) {
    this.startup = Array.from(this.history(0))
  }

  ready() {
    this.startup = undefined
  }

  private *history(after: number) {
    for (const event of this.store.readAfter(after)) {
      if (event.type !== 'agent.delta') yield sanitized(event)
    }
  }

  private deliver(receive: Listener, event: BackendEvent) {
    try {
      receive(event)
    } catch {
      this.log.error('events.projectionFailed ' + event.type + ' ' + event.sequence)
    }
  }

  publish(draft: EventDraft) {
    const event = this.store.append(sanitized(draft))
    this.enqueue([event])
    return event
  }

  publishMany(drafts: EventDraft[], apply?: () => void) {
    this.enqueue(
      this.store.appendMany(
        drafts.map((d) => sanitized(d)),
        apply,
      ),
    )
  }

  private enqueue(events: BackendEvent[]) {
    const busy = this.queue.length > 0
    for (const event of events) {
      this.startup?.push(event)
      this.queue.push(event)
    }
    if (!busy) {
      for (const next of this.queue) for (const receive of this.listeners) this.deliver(receive, next)
      this.queue.length = 0
    }
  }

  subscribe(after: number, receive: Listener) {
    for (const event of this.startup ?? this.history(after)) {
      if (event.sequence > after) this.deliver(receive, event)
    }
    const listener: Listener = (event) => {
      if (event.sequence > after) receive(event)
    }
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  stream(after: number, receive: Listener) {
    const until = this.store.state().sequence
    const history = this.history(after)
    let pending: BackendEvent[] | undefined = []
    const listener: Listener = (event) => {
      if (event.sequence <= after) return
      if (pending) pending.push(event)
      else receive(event)
    }
    this.listeners.add(listener)
    return {
      close: () => {
        this.listeners.delete(listener)
      },
      *backlog() {
        for (const event of history) {
          if (event.sequence > until) break
          yield event
        }
        yield* pending!
        pending = undefined
      },
    }
  }
}
