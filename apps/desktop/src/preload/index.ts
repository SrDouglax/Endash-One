import { contextBridge, ipcRenderer } from 'electron'
import type { Connection } from '@endash/protocol'

export interface Bridge {
  connection(): Promise<Connection>
  capture(): Promise<string>
}

const bridge: Bridge = {
  connection: () => ipcRenderer.invoke('backend.connection'),
  capture: () => ipcRenderer.invoke('window.capture'),
}
contextBridge.exposeInMainWorld('endash', bridge)
