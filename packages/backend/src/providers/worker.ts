import { lstatSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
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
    private readonly geminiLoginApproved: boolean,
  ) {}

  command(args: string[], command = this.path) {
    const interpreters = this.pins.resolve(this.name, this.path)
    if (command !== this.path) {
      const runtime = interpreters[0]
      if (!runtime || !args.includes(this.path) || basename(command) !== basename(runtime))
        throw new Rejected('providers.invalidExecutable')
      command = runtime
    }
    const options = this.sandbox.slice(0, -1)
    workerFiles(options, this.path, this.name, interpreters)
    return [...options, '--', command, ...args]
  }

  spawn(args: string[], extra: NodeJS.ProcessEnv = {}, command = this.path, detached = false) {
    const launch = this.command(args, command)
    const options = { detached, env: { ...extra, PATH: systemPath, LANG: process.env.LANG } }
    const googleLogin =
      this.geminiLoginApproved &&
      args.includes('--acp') &&
      lstatSync(join(homedir(), '.gemini/oauth_creds.json'), { throwIfNoEntry: false })?.isFile()
    if (googleLogin)
      launch.splice(launch.indexOf('--'), 0, '--ro-bind-data', '3', join(homedir(), '.gemini/settings.json'))
    const child = googleLogin
      ? spawn(bwrap, launch, { ...options, stdio: ['pipe', 'pipe', 'pipe', 'pipe'] })
      : spawn(bwrap, launch, options)
    const settings = child.stdio[3]
    if (settings && 'end' in settings) {
      settings.on('error', () => {})
      settings.end(JSON.stringify({ security: { auth: { selectedType: 'oauth-personal' } } }))
    }
    child.stderr.resume()
    child.stdin.on('error', () => {})
    child.on('error', () => child.stdout.destroy(new Rejected('providers.workerFailed')))
    return child
  }
}
