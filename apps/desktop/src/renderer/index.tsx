import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { EndashWorkspace, I18n, ProtocolBackend, WorkspaceRuntime } from '@endash/ui'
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
  readonly runtime = new WorkspaceRuntime({
    source: this.backend.workspace,
    providers: this.backend.providers,
    services: this.backend.services,
    connection: this.backend.connection,
    capture: () => window.endash.capture(),
    i18n: this.i18n,
  })

  mount(element: HTMLElement) {
    createRoot(element).render(
      <StrictMode>
        <EndashWorkspace runtime={this.runtime} />
      </StrictMode>,
    )
    window.addEventListener('pagehide', () => this.dispose(), { once: true })
  }

  private dispose() {
    this.runtime.dispose()
    this.backend.dispose()
  }
}

const root = document.getElementById('root')
if (!root) throw new Error('Missing #root element')
new DesktopApp().mount(root)
