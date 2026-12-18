import type { AppUpdates, AppUpdateState } from '@endash/ui'
import type { Bridge } from '../preload/index.js'

export class ElectronAppUpdates implements AppUpdates {
  private state: AppUpdateState = { status: 'idle' }
  private readonly listeners = new Set<() => void>()
  private readonly detach: () => void

  constructor(private readonly bridge: Bridge) {
    this.detach = bridge.onUpdateState(state => this.update(state))
    void bridge.updateState().then(state => this.update(state), () => undefined)
  }

  readonly getSnapshot = (): AppUpdateState => this.state

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  restart() {
    void this.bridge.restartToUpdate().catch(() => undefined)
  }

  dispose() {
    this.detach()
    this.listeners.clear()
  }

  private update(state: AppUpdateState) {
    if (state.status === this.state.status && (state.status !== 'ready' || this.state.status === 'ready' && state.version === this.state.version)) return
    this.state = state
    for (const listener of this.listeners) listener()
  }
}
