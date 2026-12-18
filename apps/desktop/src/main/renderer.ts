import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, ipcMain, nativeTheme, net, Notification, protocol, shell, type IpcMainInvokeEvent } from 'electron'
import type { Connection } from '@endash/protocol'
import type { UpdateState } from './updater.js'

const development = import.meta.env.DEV && process.env.ELECTRON_RENDERER_URL
export const origin = development ? new URL(development).origin : 'endash://desktop'
if (development) app.commandLine.appendSwitch('disable-http-cache')
const page = origin + '/'
const LOCALES = new Set(['en', 'es', 'ru', 'pt-BR'])

protocol.registerSchemesAsPrivileged([{
  scheme: 'endash',
  privileges: { standard: true, secure: true, supportFetchAPI: true },
}])

export interface WindowHooks {
  connection(): Connection
  locale(code: string): void
  recover(reason: 'load' | 'crash'): Promise<boolean>
  update(): UpdateState
  restartToUpdate(): void
}

const RELOAD_WINDOW = 60000
const RELOAD_LIMIT = 3

export function createWindow(hooks: WindowHooks) {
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
        `default-src 'self'; img-src 'self' blob:; connect-src 'self' data: ${hooks.connection().url}; object-src 'none'; base-uri 'none'; frame-src 'none'`)
      return new Response(response.body, { headers, status: response.status })
    })
  }

  const window = new BrowserWindow({
    title: 'Endash One',
    icon: join(import.meta.dirname, '../../resources/icon.png'),
    frame: false,
    minWidth: 480,
    minHeight: 400,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0a0a0a' : '#e9e9e9',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  window.webContents.on('will-navigate', event => event.preventDefault())
  const trusted = (event: IpcMainInvokeEvent) => {
    if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame
      || event.senderFrame.url !== page) {
      throw new Error('Untrusted renderer')
    }
  }
  ipcMain.handle('backend.connection', event => {
    trusted(event)
    return hooks.connection()
  })
  ipcMain.handle('update.state', event => {
    trusted(event)
    return hooks.update()
  })
  ipcMain.handle('update.restart', event => {
    trusted(event)
    hooks.restartToUpdate()
  })
  let capturing = false
  ipcMain.handle('window.capture', async event => {
    trusted(event)
    if (capturing) throw new Error('Capture in progress')
    capturing = true
    try {
      const image = await window.webContents.capturePage()
      const { width } = image.getSize()
      const scaled = width > 1600 ? image.resize({ width: 1600, quality: 'good' }) : image
      const encoded = scaled.toPNG().toString('base64')
      if (encoded.length > 8_000_000) throw new Error('Screenshot too large')
      return encoded
    } finally {
      capturing = false
    }
  })
  ipcMain.handle('app.locale', (event, code: unknown) => {
    trusted(event)
    if (typeof code !== 'string' || !LOCALES.has(code)) throw new Error('Unsupported locale')
    hooks.locale(code)
  })
  let changedAt = 0
  const state = () => ({ maximized: window.isMaximized() || window.isFullScreen(), focused: window.isFocused() })
  const publish = () => {
    if (!window.isDestroyed()) window.webContents.send('window.state', state())
  }
  const changed = () => {
    changedAt = Date.now()
    publish()
  }
  window.on('maximize', changed)
  window.on('unmaximize', changed)
  window.on('enter-full-screen', changed)
  window.on('leave-full-screen', changed)
  window.on('focus', publish)
  window.on('blur', publish)
  ipcMain.handle('window.state', event => {
    trusted(event)
    return state()
  })
  ipcMain.handle('window.minimize', event => {
    trusted(event)
    window.minimize()
  })
  ipcMain.handle('window.toggleMaximize', event => {
    trusted(event)
    if (Date.now() - changedAt < 400) return
    if (window.isFullScreen()) window.setFullScreen(false)
    else if (window.isMaximized()) window.unmaximize()
    else window.maximize()
  })
  ipcMain.handle('window.close', event => {
    trusted(event)
    window.close()
  })
  const notices = new Map<string, Notification>()
  const text = (value: unknown, limit: number) => {
    if (typeof value !== 'string' || value.length === 0) throw new Error('Invalid notification')
    return value.slice(0, limit)
  }
  ipcMain.handle('notification.show', (event, notice: unknown) => {
    trusted(event)
    if (typeof notice !== 'object' || notice === null) throw new Error('Invalid notification')
    const fields = notice as Record<string, unknown>
    const id = text(fields.id, 200)
    const title = text(fields.title, 200)
    const body = text(fields.body, 600)
    if (window.isFocused() || !Notification.isSupported() || notices.has(id)) return
    const shown = new Notification({ title, body, icon: join(import.meta.dirname, '../../resources/icon.png') })
    shown.on('click', () => {
      notices.delete(id)
      if (window.isDestroyed()) return
      if (window.isMinimized()) window.restore()
      window.show()
      window.focus()
      window.webContents.send('notification.activate', id)
    })
    shown.on('close', () => notices.delete(id))
    notices.set(id, shown)
    shown.show()
  })
  ipcMain.handle('notification.dismiss', (event, id: unknown) => {
    trusted(event)
    const key = text(id, 200)
    notices.get(key)?.close()
    notices.delete(key)
  })
  window.on('closed', () => {
    for (const notice of notices.values()) notice.close()
    notices.clear()
  })
  const reloads: number[] = []
  let recovering = false
  const load = () => {
    window.loadURL(page).catch(() => undefined)
  }
  const recover = (reason: 'load' | 'crash') => {
    if (window.isDestroyed() || recovering) return
    const now = Date.now()
    while (reloads.length > 0 && now - (reloads[0] ?? now) > RELOAD_WINDOW) reloads.shift()
    if (reloads.length < RELOAD_LIMIT) {
      reloads.push(now)
      setTimeout(() => {
        if (!window.isDestroyed()) load()
      }, 500 * reloads.length)
      return
    }
    recovering = true
    void hooks.recover(reason).then(retry => {
      recovering = false
      if (!retry || window.isDestroyed()) return
      reloads.length = 0
      load()
    })
  }
  window.webContents.on('did-fail-load', (_event, code, description, _url, mainFrame) => {
    if (!mainFrame || code === -3) return
    console.error(`Window failed to load ${code} ${description}`)
    recover('load')
  })
  window.webContents.on('render-process-gone', (_event, details) => {
    if (details.reason === 'clean-exit') return
    console.error(`Renderer gone ${details.reason} ${details.exitCode}`)
    recover('crash')
  })
  load()
  return window
}
