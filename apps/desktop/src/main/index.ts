import { homedir } from 'node:os'
import { join } from 'node:path'
import { app, dialog, Menu, Tray, nativeImage, type BrowserWindow } from 'electron'
import { BackendSupervisor, SystemKeyring } from './backend.js'
import { createWindow, origin } from './renderer.js'
import { AppUpdater } from './updater.js'

interface Labels {
  open: string
  quit: string
  retry: string
  loadFailed: string
  crashed: string
  backendFailed: string
  detail: string
}

const LABELS: Readonly<Record<string, Labels>> = {
  en: {
    open: 'Open Endash One',
    quit: 'Quit',
    retry: 'Try again',
    loadFailed: 'The window could not load',
    crashed: 'The window stopped working',
    backendFailed: 'The Endash One service stopped and could not restart',
    detail: 'Your agents and history are saved. Try again, or quit and open Endash One later.',
  },
  es: {
    open: 'Abrir Endash One',
    quit: 'Salir',
    retry: 'Reintentar',
    loadFailed: 'No se pudo cargar la ventana',
    crashed: 'La ventana dejó de funcionar',
    backendFailed: 'El servicio de Endash One se detuvo y no pudo reiniciarse',
    detail: 'Tus agentes y tu historial están guardados. Reintenta, o sal y abre Endash One más tarde.',
  },
  'pt-BR': {
    open: 'Abrir o Endash One',
    quit: 'Sair',
    retry: 'Tentar de novo',
    loadFailed: 'Não foi possível carregar a janela',
    crashed: 'A janela parou de funcionar',
    backendFailed: 'O serviço do Endash One parou e não conseguiu reiniciar',
    detail: 'Seus agentes e seu histórico estão salvos. Tente de novo, ou saia e abra o Endash One mais tarde.',
  },
  ru: {
    open: 'Открыть Endash One',
    quit: 'Выйти',
    retry: 'Повторить',
    loadFailed: 'Не удалось загрузить окно',
    crashed: 'Окно перестало работать',
    backendFailed: 'Служба Endash One остановилась и не смогла перезапуститься',
    detail: 'Ваши агенты и история сохранены. Повторите попытку или выйдите и откройте Endash One позже.',
  },
}

function trayIcon() {
  return nativeImage.createFromPath(join(import.meta.dirname, '../../resources/tray.png'))
}

function initialLocale(): string {
  const system = app.getLocale()
  if (system.startsWith('pt')) return 'pt-BR'
  const base = system.split('-')[0] ?? 'en'
  return base in LABELS ? base : 'en'
}

class Desktop {
  private window?: BrowserWindow
  private tray?: Tray
  private quitting = false
  private locale = initialLocale()
  private readonly backend: BackendSupervisor
  private readonly updater = new AppUpdater(state => {
    if (this.window && !this.window.isDestroyed()) this.window.webContents.send('update.state', state)
  })

  constructor() {
    this.backend = new BackendSupervisor(origin, new SystemKeyring(), {
      restarted: () => {
        if (this.window && !this.window.isDestroyed()) this.window.webContents.reloadIgnoringCache()
      },
      failed: () => void this.backendFailed(),
    })
  }

  private get labels(): Labels {
    return LABELS[this.locale] ?? LABELS.en as Labels
  }

  async start() {
    app.on('second-instance', () => this.show())
    app.on('activate', () => this.show())
    app.on('before-quit', event => {
      event.preventDefault()
      if (this.quitting) return
      this.quitting = true
      const deadline = setTimeout(() => {
        console.error('Shutdown took too long, exiting')
        app.exit(1)
      }, 9000)
      void this.backend.stop().catch(error => console.error('Backend shutdown failed', error)).finally(() => {
        clearTimeout(deadline)
        this.tray?.destroy()
        this.updater.finish()
        app.exit()
      })
    })
    process.once('SIGINT', () => app.quit())
    process.once('SIGTERM', () => app.quit())

    const connection = await this.backend.start()
    if (this.quitting) return
    this.tray = new Tray(trayIcon())
    this.tray.setToolTip('Endash One')
    this.buildMenu()
    this.tray.on('click', () => this.show())
    this.window = createWindow({
      connection: () => this.backend.active ?? connection,
      locale: code => this.setLocale(code),
      recover: reason => this.ask(reason === 'load' ? this.labels.loadFailed : this.labels.crashed),
      update: () => this.updater.state,
      restartToUpdate: () => {
        if (this.updater.requestRestart()) app.quit()
      },
    })
    this.updater.start()
    this.window.on('close', event => {
      if (this.quitting) return
      event.preventDefault()
      this.window?.hide()
    })
  }

  private setLocale(code: string) {
    if (!(code in LABELS) || code === this.locale) return
    this.locale = code
    this.buildMenu()
  }

  private buildMenu() {
    this.tray?.setContextMenu(Menu.buildFromTemplate([
      { label: this.labels.open, click: () => this.show() },
      { label: this.labels.quit, click: () => app.quit() },
    ]))
  }

  private async ask(message: string): Promise<boolean> {
    if (this.quitting) return false
    const options = {
      type: 'error' as const,
      title: 'Endash One',
      message,
      detail: this.labels.detail,
      buttons: [this.labels.retry, this.labels.quit],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    }
    const window = this.window && !this.window.isDestroyed() ? this.window : undefined
    const { response } = window ? await dialog.showMessageBox(window, options) : await dialog.showMessageBox(options)
    if (response === 0) return true
    app.quit()
    return false
  }

  private async backendFailed() {
    if (await this.ask(this.labels.backendFailed)) {
      try {
        await this.backend.start()
        if (this.window && !this.window.isDestroyed()) this.window.webContents.reloadIgnoringCache()
      } catch (error) {
        console.error('Backend restart failed', error)
        void this.backendFailed()
      }
    }
  }

  private show() {
    if (this.window?.isMinimized()) this.window.restore()
    this.window?.show()
    this.window?.focus()
  }
}

if (!app.isPackaged) {
  app.setPath('userData', join(app.getPath('appData'), 'Endash One Dev'))
  process.env.ENDASH_HOME ||= join(homedir(), '.endash-dev')
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  void app.whenReady().then(() => new Desktop().start()).catch(error => {
    console.error('Unable to start Endash One', error)
    app.exit(1)
  })
}
