import type { InterfacePreferences } from '@endash/protocol'
import type { EventBus } from './events.js'
import type { MethodRegistry } from './protocol/registry.js'

export class UserPreferences {
  private state: InterfacePreferences = { locale: 'system', theme: 'system', motion: 'system', onboarding: null }

  constructor(events: EventBus, methods: MethodRegistry) {
    events.subscribe(0, (event) => {
      if (event.type === 'preferences.changed') this.state = event.payload
    })
    methods.register('preferences.get', () => this.current)
    methods.register('preferences.update', (patch) => {
      const next = { ...this.state, ...patch }
      if (JSON.stringify(next) !== JSON.stringify(this.state))
        events.publish({ type: 'preferences.changed', payload: next })
      return this.current
    })
  }

  get current() {
    return this.state
  }
}
