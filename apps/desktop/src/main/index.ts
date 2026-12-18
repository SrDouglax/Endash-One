import { join } from 'node:path'
import { app, Menu, Tray, nativeImage, type BrowserWindow } from 'electron'
import { SystemKeyring, UtilityBackend, type BackendProcess } from './backend.js'
import { createWindow, origin } from './renderer.js'

function trayIcon() {
  return nativeImage.createFromPath(join(import.meta.dirname, '../../resources/tray.png'))
}

class Desktop {
  private window?: BrowserWindow
  private tray?: Tray
  private quitting = false

  constructor(private readonly backend: BackendProcess) {}

  async start() {
    app.on('second-instance', () => this.show())
    app.on('activate', () => this.show())
    app.on('before-quit', event => {
      event.preventDefault()
      if (this.quitting) return
      this.quitting = true
      void this.backend.stop().then(() => {
        this.tray?.destroy()
        app.exit()
      })
    })
    process.once('SIGINT', () => app.quit())
    process.once('SIGTERM', () => app.quit())

    const connection = await this.backend.ready
    if (this.quitting) return
    this.tray = new Tray(trayIcon())
    this.tray.setToolTip('Endash One')
    this.tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open Endash One', click: () => this.show() },
      { label: 'Quit', click: () => app.quit() },
    ]))
    this.tray.on('click', () => this.show())
    this.window = createWindow(connection)
    this.window.on('close', event => {
      if (this.quitting) return
      event.preventDefault()
      this.window?.hide()
    })
  }

  private show() {
    if (this.window?.isMinimized()) this.window.restore()
    this.window?.show()
    this.window?.focus()
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  void app.whenReady().then(() => {
    const backend = new UtilityBackend(origin, new SystemKeyring(), () => {
      console.error('Backend exited unexpectedly')
      app.exit(1)
    })
    return new Desktop(backend).start()
  }).catch(() => {
    console.error('Unable to start Endash One')
    app.quit()
  })
}
