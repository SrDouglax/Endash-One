import { spawn } from 'node:child_process'
import { homedir } from 'node:os'
import { app } from 'electron'
import electronUpdater from 'electron-updater'

export type UpdateState =
  | { readonly status: 'idle' }
  | { readonly status: 'ready'; readonly version: string }

const FIRST_CHECK = 15_000
const CHECK_EVERY = 4 * 60 * 60 * 1000
const WAIT_AND_OPEN = 'while kill -0 "$1" 2>/dev/null; do sleep 0.2; done; shift; exec "$@"'

export class AppUpdater {
  private ready: string | null = null
  private destination = process.env.APPIMAGE ?? null
  private relaunch = false
  private timers: ReturnType<typeof setTimeout>[] = []

  constructor(private readonly changed: (state: UpdateState) => void) {}

  get supported(): boolean {
    return app.isPackaged && Boolean(process.env.APPIMAGE)
  }

  get state(): UpdateState {
    return this.ready ? { status: 'ready', version: this.ready } : { status: 'idle' }
  }

  start() {
    if (!this.supported) return
    const updater = electronUpdater.autoUpdater
    updater.autoDownload = true
    updater.autoInstallOnAppQuit = false
    updater.on('update-downloaded', info => {
      this.ready = info.version
      this.changed(this.state)
    })
    updater.on('appimage-filename-updated', (path: string) => {
      this.destination = path
    })
    updater.on('error', error => console.error('Update check failed', error.message))
    const check = () => {
      if (this.ready) return
      void updater.checkForUpdates().catch(error => console.error('Update check failed', error instanceof Error ? error.message : error))
    }
    this.timers.push(setTimeout(check, FIRST_CHECK), setInterval(check, CHECK_EVERY))
  }

  requestRestart(): boolean {
    if (!this.ready) return false
    this.relaunch = true
    return true
  }

  finish() {
    for (const timer of this.timers) clearTimeout(timer)
    if (!this.ready) return
    try {
      electronUpdater.autoUpdater.quitAndInstall(true, false)
    } catch (error) {
      console.error('Update install failed', error)
      return
    }
    if (this.relaunch && this.destination) this.reopen(this.destination)
  }

  private reopen(path: string) {
    const env: NodeJS.ProcessEnv = { ...process.env, ENDASH_RESUME_AGENTS: '1' }
    for (const key of ['APPDIR', 'APPIMAGE', 'ARGV0', 'OWD', 'APPIMAGE_SILENT_INSTALL', 'APPIMAGE_EXIT_AFTER_INSTALL']) delete env[key]
    const child = spawn('/bin/sh', ['-c', WAIT_AND_OPEN, 'endash-reopen', String(process.pid), path, ...process.argv.slice(1)], {
      detached: true,
      cwd: homedir(),
      stdio: 'ignore',
      env,
    })
    child.unref()
  }
}
