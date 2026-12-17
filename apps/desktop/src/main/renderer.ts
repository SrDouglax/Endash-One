import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { BrowserWindow, ipcMain, net, protocol } from 'electron'
import type { Connection } from '@endash/protocol'

const development = import.meta.env.DEV && process.env.ELECTRON_RENDERER_URL
export const origin = development ? new URL(development).origin : 'endash://desktop'
const page = origin + '/'

protocol.registerSchemesAsPrivileged([{
  scheme: 'endash',
  privileges: { standard: true, secure: true, supportFetchAPI: true },
}])

export function createWindow(connection: Connection) {
  if (!development) {
    protocol.handle('endash', async request => {
      const { host, pathname } = new URL(request.url)
      if (host !== 'desktop' || !/^\/(assets\/[\w.-]+)?$/.test(pathname)) {
        return new Response(null, { status: 404 })
      }
      const file = pathname === '/' ? 'index.html' : pathname.slice(1)
      const response = await net.fetch(pathToFileURL(join(import.meta.dirname, '../renderer', file)).href)
      if (pathname !== '/') return response
      const headers = new Headers(response.headers)
      headers.set('Content-Security-Policy',
        `default-src 'self'; connect-src ${connection.url}; object-src 'none'; base-uri 'none'; frame-src 'none'`)
      return new Response(response.body, { headers, status: response.status })
    })
  }

  const window = new BrowserWindow({
    title: 'Endash One',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', event => event.preventDefault())
  ipcMain.handle('backend.connection', event => {
    if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame
      || event.senderFrame.url !== page) {
      throw new Error('Untrusted renderer')
    }
    return connection
  })
  void window.loadURL(page)
  return window
}
