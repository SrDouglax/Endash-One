import type { SystemNotice, SystemNotifier } from '@endash/ui'
import type { Bridge } from '../preload/index.js'

export class ElectronSystemNotifier implements SystemNotifier {
  constructor(private readonly bridge: Bridge) {}

  show(notice: SystemNotice): void {
    void this.bridge.notify(notice).catch(() => undefined)
  }

  dismiss(id: string): void {
    void this.bridge.dismissNotification(id).catch(() => undefined)
  }

  onActivate(listener: (id: string) => void): () => void {
    return this.bridge.onNotificationActivate(listener)
  }
}
