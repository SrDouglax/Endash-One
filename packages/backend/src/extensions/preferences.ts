import type { EventBus } from '../events.js'

export class Preferences {
  private readonly disabled = new Set<string>()
  private readonly hidden = new Set<string>()
  selected: string | null = null
  readonly close: () => void

  constructor(events: EventBus) {
    this.close = events.subscribe(0, event => {
      switch (event.type) {
        case 'plugin.lifecycle': {
          const { action, id } = event.payload
          if (action === 'disabled') this.disabled.add(id)
          if (action === 'enabled' || action === 'uninstalled') this.disabled.delete(id)
          break
        }
        case 'feature.changed':
          if (event.payload.enabled) this.hidden.delete(event.payload.id)
          else this.hidden.add(event.payload.id)
          break
        case 'theme.selected':
          this.selected = event.payload.id
          break
      }
    })
  }

  plugin(id: string) {
    return !this.disabled.has(id)
  }

  feature(id: string) {
    return !this.hidden.has(id)
  }
}
