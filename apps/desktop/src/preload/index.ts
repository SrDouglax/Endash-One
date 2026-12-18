import { contextBridge, ipcRenderer } from 'electron'
import type { Connection } from '@endash/protocol'

export interface WindowState {
  maximized: boolean
  focused: boolean
}

export interface Bridge {
  connection(): Promise<Connection>
  capture(): Promise<string>
  setLocale(code: string): Promise<void>
  windowState(): Promise<WindowState>
  onWindowState(listener: (state: WindowState) => void): () => void
  minimize(): Promise<void>
  toggleMaximize(): Promise<void>
  close(): Promise<void>
  notify(notice: SystemNotice): Promise<void>
  dismissNotification(id: string): Promise<void>
  onNotificationActivate(listener: (id: string) => void): () => void
  updateState(): Promise<UpdateState>
  onUpdateState(listener: (state: UpdateState) => void): () => void
  restartToUpdate(): Promise<void>
}

export type UpdateState =
  | { readonly status: 'idle' }
  | { readonly status: 'ready'; readonly version: string }

function updateState(value: unknown): UpdateState | null {
  if (typeof value !== 'object' || value === null) return null
  const { status, version } = value as Record<string, unknown>
  if (status === 'idle') return { status }
  if (status === 'ready' && typeof version === 'string') return { status, version }
  return null
}

export interface SystemNotice {
  id: string
  title: string
  body: string
}

const bridge: Bridge = {
  connection: () => ipcRenderer.invoke('backend.connection'),
  capture: () => ipcRenderer.invoke('window.capture'),
  setLocale: code => ipcRenderer.invoke('app.locale', code),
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
  notify: notice => ipcRenderer.invoke('notification.show', { id: notice.id, title: notice.title, body: notice.body }),
  dismissNotification: id => ipcRenderer.invoke('notification.dismiss', id),
  onNotificationActivate: listener => {
    const receive = (_event: unknown, id: unknown) => {
      if (typeof id === 'string') listener(id)
    }
    ipcRenderer.on('notification.activate', receive)
    return () => {
      ipcRenderer.removeListener('notification.activate', receive)
    }
  },
  updateState: async () => updateState(await ipcRenderer.invoke('update.state')) ?? { status: 'idle' },
  onUpdateState: listener => {
    const receive = (_event: unknown, value: unknown) => {
      const state = updateState(value)
      if (state) listener(state)
    }
    ipcRenderer.on('update.state', receive)
    return () => {
      ipcRenderer.removeListener('update.state', receive)
    }
  },
  restartToUpdate: () => ipcRenderer.invoke('update.restart'),
}
contextBridge.exposeInMainWorld('endash', bridge)
