import { app, Menu, Tray, nativeImage, type BrowserWindow } from 'electron'
import { SystemKeyring, UtilityBackend, type BackendProcess } from './backend.js'
import { createWindow, origin } from './renderer.js'

function trayIcon() {
  const pixels = Buffer.alloc(32 * 32 * 4)
  for (let y = 4; y < 28; y++) {
    for (let x = 4; x < 28; x++) {
      const dash = y >= 14 && y < 18 && x >= 8 && x < 24
      pixels.writeUInt32LE(dash ? 0xffffffff : 0xff202020, (y * 32 + x) * 4)
    }
  }
  return nativeImage.createFromBitmap(pixels, { width: 32, height: 32 })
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
