import type { WindowFrame, WindowFrameState } from '@endash/ui'
import type { Bridge } from '../preload/index.js'

export class ElectronWindowFrame implements WindowFrame {
  private state: WindowFrameState = { maximized: false, focused: true }
  private readonly listeners = new Set<() => void>()
  private readonly detach: () => void

  constructor(private readonly bridge: Bridge) {
    this.detach = bridge.onWindowState(state => this.update(state))
    void bridge.windowState().then(state => this.update(state), () => undefined)
  }

  readonly getSnapshot = (): WindowFrameState => this.state

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  minimize(): void {
    void this.bridge.minimize()
  }

  toggleMaximize(): void {
    void this.bridge.toggleMaximize()
  }

  close(): void {
    void this.bridge.close()
  }

  dispose(): void {
    this.detach()
    this.listeners.clear()
  }

  private update(state: WindowFrameState): void {
    if (state.maximized === this.state.maximized && state.focused === this.state.focused) return
    this.state = state
    for (const listener of this.listeners) listener()
  }
}
