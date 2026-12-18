import { randomUUID } from 'node:crypto'
import { eventSchema, type BackendEvent, type EventDraft } from '@endash/protocol'

type Listener = (event: BackendEvent) => void

export class MemoryBus {
  readonly events: BackendEvent[] = []
  private readonly listeners = new Set<Listener>()
  private readonly queue: BackendEvent[] = []

  constructor(history: EventDraft[] = []) {
    for (const draft of history) this.events.push(this.stamp(draft))
  }

  private stamp(draft: EventDraft): BackendEvent {
    return eventSchema.parse({
      ...draft,
      id: randomUUID(),
      timestamp: new Date().toISOString(),
      sequence: this.events.length + 1,
    })
  }

  publish(draft: EventDraft) {
    const event = this.stamp(draft)
    this.events.push(event)
    this.enqueue([event])
    return event
  }

  publishMany(drafts: EventDraft[], apply?: () => void) {
    const events = drafts.map((draft) => {
      const event = this.stamp(draft)
      this.events.push(event)
      return event
    })
    apply?.()
    this.enqueue(events)
  }

  private enqueue(events: BackendEvent[]) {
    const busy = this.queue.length > 0
    this.queue.push(...events)
    if (busy) return
    for (const next of this.queue) for (const receive of this.listeners) receive(next)
    this.queue.length = 0
  }

  subscribe(after: number, receive: Listener) {
    for (const event of [...this.events]) if (event.sequence > after) receive(event)
    this.listeners.add(receive)
    return () => {
      this.listeners.delete(receive)
    }
  }

  stream(after: number, receive: Listener) {
    const close = this.subscribe(after, receive)
    return { backlog: () => [], close }
  }

  of<T extends BackendEvent['type']>(type: T) {
    return this.events.filter((event): event is Extract<BackendEvent, { type: T }> => event.type === type)
  }
}
