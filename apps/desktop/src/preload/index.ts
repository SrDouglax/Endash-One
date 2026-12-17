import { contextBridge, ipcRenderer } from 'electron'
import type { Connection } from '@endash/protocol'

export interface Bridge {
  connection(): Promise<Connection>
}

const bridge: Bridge = {
  connection: () => ipcRenderer.invoke('backend.connection'),
}
contextBridge.exposeInMainWorld('endash', bridge)
