import { startupPath } from '../executable.js'
import type { Providers } from '../index.js'
import { base, bwrap } from '../../core/sandbox.js'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { dirname, join } from 'node:path'
import type { ProviderHealth, SetupEvent } from '@endash/protocol'
import { Rejected } from '../../ai/errors.js'
import type { Inbox } from '../../core/inbox.js'
import type { EventBus } from '../../events.js'
import { environment, harnesses, isHarness, locate, prefix, type Harness } from './harnesses.js'

type Command = { binary: string; path: string; args: string[] }
type Action = SetupEvent['action']

function command(name: Harness, action: Action): Command {
  const path = locate(name)
  const spec = harnesses[name]
  if (action === 'install' && path) throw new Rejected('providers.alreadyInstalled')
  if (action !== 'install' && !path) throw new Rejected('providers.notInstalled')
  if (path && action === 'login') return { binary: name, path, args: spec.login }
  if (path && spec.update.length) return { binary: name, path, args: spec.update }
  if (name === 'antigravity') {
    return {
      binary: 'agy-installer',
      path: '/usr/bin/bash',
      args: [
        '-c',
        'set -eo pipefail; /usr/bin/curl --proto =https --proto-redir =https -fsSL https://antigravity.google/cli/install.sh | /usr/bin/bash',
      ],
    }
  }
  const npm = (path && locate(join(dirname(path), 'npm'))) || locate('npm')
  if (!npm) throw new Rejected('providers.npmMissing')
  return { binary: 'npm', path: npm, args: ['install', '--global', spec.package + '@latest'] }
}

export class SetupActions {
  private readonly jobs = new Map<string, { id: string; controller: AbortController }>()

  constructor(
    private readonly inbox: Inbox,
    private readonly events: EventBus,
    private readonly cwd: string,
    private readonly providers: Providers,
    private readonly check: (id: string) => Promise<ProviderHealth>,
  ) {}

  start(id: string, action: Action) {
    const name = id.slice(prefix.length)
    if (!id.startsWith(prefix) || !isHarness(name)) throw new Rejected('providers.unsupportedAction')
    if ([...this.jobs.values()].some((job) => job.id === id)) throw new Rejected('providers.busy')
    const cmd = command(name, action)
    if (!this.providers.pins.verify(cmd.binary, cmd.path)) throw new Rejected('providers.binaryChanged')
    const operation = randomUUID()
    const controller = new AbortController()
    this.jobs.set(operation, { id, controller })
    const report = (phase: SetupEvent['phase']) => {
      if (!controller.signal.aborted)
        this.events.publish({
          type: 'provider.setup',
          payload: {
            id,
            operation,
            action,
            phase,
            notice: { key: 'providers.' + action + '.' + phase, params: { provider: id } },
          },
        })
    }
    controller.signal.addEventListener(
      'abort',
      () => {
        this.events.publish({
          type: 'provider.setup',
          payload: {
            id,
            operation,
            action,
            phase: 'cancelled',
            notice: { key: 'providers.setup.cancelled', params: { provider: id } },
          },
        })
      },
      { once: true },
    )
    void this.run(id, action, cmd, controller.signal, report)
      .catch(() => report('failed'))
      .finally(() => this.jobs.delete(operation))
    return { operation }
  }

  private async run(
    id: string,
    action: Action,
    cmd: Command,
    signal: AbortSignal,
    report: (phase: SetupEvent['phase']) => void,
  ) {
    if (action !== 'login' || id === prefix + 'antigravity') {
      report('pending')
      const target = [cmd.path, ...cmd.args].join(' ')
      const approved = await this.inbox.ask({ agentId: 'main', action: 'execute', target }, signal, {
        key: 'approval.provider.' + action,
        params: { provider: id, command: target },
      })
      if (!approved) return report('denied')
    }
    signal.throwIfAborted()
    const name = id.slice(prefix.length)
    const interpreters = this.providers.pins.resolve(cmd.binary, cmd.path)
    report('running')
    const terminal = locate('/usr/bin/gnome-terminal') ?? locate('/usr/bin/xterm')
    const interactive = action === 'login' || cmd.args[0] === 'update' || cmd.args[0] === 'upgrade'
    if (interactive && !terminal) throw new Rejected('providers.terminalRequired')
    const path = interactive ? terminal! : cmd.path
    const launch =
      name === 'antigravity' && action === 'login'
        ? [bwrap, ...this.providers.worker(name, cmd.path, [...base(true), '--chdir', '/tmp', '--']).command(cmd.args)]
        : [cmd.path, ...cmd.args]
    const args = interactive ? [...(path.endsWith('gnome-terminal') ? ['--wait', '--'] : ['-e']), ...launch] : cmd.args
    const env: NodeJS.ProcessEnv = environment()
    if (action !== 'login') {
      delete env.DISABLE_AUTOUPDATER
      delete env.OPENCODE_DISABLE_AUTOUPDATE
    }
    env.PATH = [...interpreters.map((file) => dirname(file)), dirname(cmd.path), ...startupPath].join(':')
    if (cmd.binary === 'agy-installer') env.PATH = '/usr/bin:/bin'
    await new Promise<void>((resolve, reject) => {
      const child = spawn(path, args, { cwd: this.cwd, env, signal, stdio: 'ignore' })
      child.on('error', reject)
      child.once('close', (code) => (code === 0 ? resolve() : reject(new Rejected('providers.setupFailed'))))
    })
    signal.throwIfAborted()
    report('checking')
    const result = await this.check(id)
    const success =
      action === 'login'
        ? result.loggedIn
        : result.version && (action === 'install' || !result.latest || result.latest === result.version)
    report(success ? 'completed' : 'failed')
  }

  cancel(operation: string) {
    const job = this.jobs.get(operation)
    if (!job) throw new Rejected('providers.unknownOperation')
    job.controller.abort()
  }

  close() {
    for (const job of this.jobs.values()) job.controller.abort()
  }
}
