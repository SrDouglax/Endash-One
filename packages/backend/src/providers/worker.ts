import { basename } from 'node:path'
import { spawn } from 'node:child_process'
import { bwrap, systemPath, workerFiles } from '../core/sandbox.js'
import { Rejected } from '../ai/errors.js'
import type { BinaryPins } from './setup/pins.js'

export { executable } from './executable.js'

export class HarnessWorker {
  constructor(
    private readonly pins: BinaryPins,
    private readonly name: string,
    readonly path: string,
    private readonly sandbox: string[],
    private readonly profile?: string,
  ) {}

  isolated(options: string[]) {
    return new HarnessWorker(this.pins, this.name, this.path, [...options, '--'], this.profile)
  }

  command(args: string[], command = this.path) {
    const interpreters = this.pins.resolve(this.name, this.path)
    if (command !== this.path) {
      const runtime = interpreters[0]
      if (!runtime || !args.includes(this.path) || basename(command) !== basename(runtime))
        throw new Rejected('providers.invalidExecutable')
      command = runtime
    }
    const options = this.sandbox.slice(0, -1)
    if (this.profile) options.unshift('--clearenv')
    workerFiles(options, this.path, this.name, interpreters)
    if (this.profile) {
      const home = '/tmp/endash-agy-home'
      options.push(
        '--bind',
        this.profile,
        home,
        '--setenv',
        'HOME',
        home,
        '--setenv',
        'XDG_CONFIG_HOME',
        home + '/.config',
        '--setenv',
        'TERM',
        'xterm-256color',
      )
    }
    return [...options, '--', command, ...args]
  }

  spawn(args: string[], extra: NodeJS.ProcessEnv = {}, command = this.path, detached = false) {
    const launch = this.command(args, command)
    const options = { detached, env: { ...extra, PATH: systemPath, LANG: process.env.LANG } }
    const child = spawn(bwrap, launch, options)
    child.stderr.resume()
    child.stdin.on('error', () => {})
    child.on('error', () => child.stdout.destroy(new Rejected('providers.workerFailed')))
    return child
  }
}
