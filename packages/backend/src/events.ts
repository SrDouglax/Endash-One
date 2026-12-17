import type { BackendEvent, EventDraft } from '@endash/protocol'
import type { Store } from './store/index.js'

type Listener = (event: BackendEvent) => void

export interface EventBus {
  publish(draft: EventDraft): BackendEvent
  subscribe(after: number, receive: Listener): () => void
}

export class PersistentEventBus implements EventBus {
  private readonly listeners = new Set<Listener>()

  constructor(private readonly store: Store) {}

  publish(draft: EventDraft) {
    const event = this.store.append(draft)
    for (const receive of this.listeners) receive(event)
    return event
  }

  subscribe(after: number, receive: Listener) {
    for (const event of this.store.readAfter(after)) receive(event)
    const listener: Listener = event => {
      if (event.sequence > after) receive(event)
    }
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
}
