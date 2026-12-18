import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { EndashWorkspace, I18n, ProtocolBackend, WorkspaceRuntime } from '@endash/ui'
import { ElectronAppUpdates } from './ElectronAppUpdates.js'
import { ElectronSystemNotifier } from './ElectronSystemNotifier.js'
import { ElectronWindowFrame } from './ElectronWindowFrame.js'
import type { Bridge } from '../preload/index.js'
import './style.css'

declare global {
  interface Window {
    endash: Bridge
  }
}

class DesktopApp {
  private readonly i18n = new I18n()
  private readonly backend = new ProtocolBackend(() => window.endash.connection(), {
    label: (origin, index) => origin === 'main'
      ? this.i18n.t('agentLabel.main')
      : this.i18n.t('agentLabel.numbered', { index }),
  })
  private readonly frame = new ElectronWindowFrame(window.endash)
  private readonly updates = new ElectronAppUpdates(window.endash)
  readonly runtime = new WorkspaceRuntime({
    source: this.backend.workspace,
    providers: this.backend.providers,
    services: this.backend.services,
    connection: this.backend.connection,
    capture: () => window.endash.capture(),
    window: this.frame,
    updates: this.updates,
    notifier: new ElectronSystemNotifier(window.endash),
    onboarding: this.backend.preferences,
    favorites: this.backend.preferences,
    i18n: this.i18n,
  })

  private readonly detachPreferences = this.backend.preferences.bind({
    i18n: this.i18n,
    theme: this.runtime.theme,
    motion: this.runtime.motion,
    sound: this.runtime.sound,
  })

  private readonly detachLocale = this.i18n.locales.subscribe(() => {
    this.announceLocale()
    this.backend.workspace.relabel()
  })

  mount(element: HTMLElement) {
    this.announceLocale()
    createRoot(element).render(
      <StrictMode>
        <EndashWorkspace runtime={this.runtime} />
      </StrictMode>,
    )
    window.addEventListener('pagehide', () => this.dispose(), { once: true })
  }

  private announceLocale() {
    void window.endash.setLocale(this.i18n.locales.locale).catch(() => undefined)
  }

  private dispose() {
    this.detachLocale()
    this.detachPreferences()
    this.runtime.dispose()
    this.backend.dispose()
    this.frame.dispose()
    this.updates.dispose()
  }
}

const root = document.getElementById('root')
if (!root) throw new Error('Missing #root element')
new DesktopApp().mount(root)
