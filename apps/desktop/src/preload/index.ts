import { contextBridge, ipcRenderer } from 'electron'
import type { Connection } from '@endash/protocol'

export interface WindowState {
  maximized: boolean
  focused: boolean
}

export interface Bridge {
  connection(): Promise<Connection>
  capture(): Promise<string>
  windowState(): Promise<WindowState>
  onWindowState(listener: (state: WindowState) => void): () => void
  minimize(): Promise<void>
  toggleMaximize(): Promise<void>
  close(): Promise<void>
}

const bridge: Bridge = {
  connection: () => ipcRenderer.invoke('backend.connection'),
  capture: () => ipcRenderer.invoke('window.capture'),
  windowState: () => ipcRenderer.invoke('window.state'),
  onWindowState: listener => {
    const receive = (_event: unknown, state: unknown) => {
      if (typeof state !== 'object' || state === null) return
      const { maximized, focused } = state as Record<string, unknown>
      if (typeof maximized === 'boolean' && typeof focused === 'boolean') listener({ maximized, focused })
    }
    ipcRenderer.on('window.state', receive)
    return () => {
      ipcRenderer.removeListener('window.state', receive)
    }
  },
  minimize: () => ipcRenderer.invoke('window.minimize'),
  toggleMaximize: () => ipcRenderer.invoke('window.toggleMaximize'),
  close: () => ipcRenderer.invoke('window.close'),
}
contextBridge.exposeInMainWorld('endash', bridge)
