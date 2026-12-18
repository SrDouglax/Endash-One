import { spawn } from 'node:child_process'
import { statSync } from 'node:fs'
import { resolve } from 'node:path'
import { homedir } from 'node:os'
import type { Invocation } from './contracts.js'
import { canonical } from '../core/permissions.js'
import { bwrap, systemPath } from '../core/sandbox.js'
import type { Workspaces } from '../workspace/index.js'
import { Rejected } from './errors.js'

export class Shell {
  constructor(private readonly workspaces: Workspaces) {}

  async run(command: string, ctx: Invocation, cwd = '.', network = false, timeout = 120000) {
    const original = canonical(resolve(ctx.agent.folder, cwd))
    if (!statSync(original).isDirectory()) throw new Rejected('agent.invalidFolder')
    const full = ctx.agent.mode === 'full'
    const scope = { cwd: original, network: network || full }
    if (!(await ctx.authorize('execute', command, scope))) throw new Rejected('permissions.denied')
    if (scope.network && !(await ctx.authorize('network', command, scope)))
      throw new Rejected('permissions.networkDenied')
    return this.workspaces.external(ctx.agent, ctx.taskId, original, (folder) =>
      this.execute(ctx, command, folder, full, network, timeout),
    )
  }

  private async execute(
    ctx: Invocation,
    command: string,
    folder: string,
    full: boolean,
    network: boolean,
    timeout: number,
  ) {
    const args = await this.workspaces.sandbox.command(ctx.agent, folder, { full, network })
    await ctx.wait()
    ctx.signal.throwIfAborted()
    if (canonical(folder) !== folder) throw new Rejected('permissions.pathChanged')
    const env = {
      PATH: systemPath,
      LANG: process.env.LANG,
      HOME: full ? homedir() : '/tmp',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: '/dev/null',
    }
    return new Promise<string>((resolve, reject) => {
      const child = spawn(bwrap, ['--args', '3', '/bin/sh', '-c', command], {
        detached: true,
        env,
        stdio: ['ignore', 'pipe', 'pipe', 'pipe'],
      })
      const pipe = child.stdio[3]!
      pipe.on('error', () => {})
      if ('end' in pipe) pipe.end(args.join('\0') + '\0')
      let output = ''
      let expired = false
      const stop = () => {
        if (child.pid)
          try {
            process.kill(-child.pid, 'SIGKILL')
          } catch {}
      }
      const timer = setTimeout(() => {
        expired = true
        stop()
      }, timeout)
      ctx.signal.addEventListener('abort', stop, { once: true })
      const append = (data: Buffer) => {
        output = (output + data.toString()).slice(-65536)
      }
      child.stdout!.on('data', append)
      child.stderr!.on('data', append)
      child.on('error', () => reject(new Rejected('shell.startFailed')))
      child.on('close', (code) => {
        clearTimeout(timer)
        ctx.signal.removeEventListener('abort', stop)
        if (expired) reject(new Rejected('shell.timeout'))
        else if (output.startsWith('bwrap:')) reject(new Rejected('shell.sandboxUnavailable'))
        else resolve(JSON.stringify({ code, output }))
      })
    })
  }
}
