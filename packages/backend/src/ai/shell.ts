import type { Workspaces } from '../workspace/index.js'
import { spawn } from 'node:child_process'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { setImmediate } from 'node:timers/promises'
import { dirname, join, resolve } from 'node:path'
import { homedir } from 'node:os'
import type { Home } from '../home.js'
import type { Invocation } from './contracts.js'
import { canonical, type PermissionEngine } from '../core/permissions.js'
import { within } from './graph.js'
import { Rejected } from './errors.js'

const base = resolve(import.meta.dirname, '../../../..')
const guard = resolve(import.meta.dirname, '../../native/protect.py')

export class Shell {
  constructor(private readonly home: Home, private readonly permissions: PermissionEngine, private readonly workspaces: Workspaces) {}

  async run(command: string, ctx: Invocation, cwd = '.', network = false) {
    const original = canonical(resolve(ctx.agent.folder, cwd))
    if (!statSync(original).isDirectory()) throw new Rejected('agent.invalidFolder')
    const full = ctx.agent.mode === 'full'
    const scope = { cwd: original, network: network || full }
    if (!await ctx.authorize('execute', command, scope)) throw new Rejected('permissions.denied')
    if (network && !await ctx.authorize('network', command, scope)) throw new Rejected('permissions.networkDenied')
    return this.workspaces.external(ctx.agent,ctx.taskId,original,
      folder => this.execute(ctx,command,folder,full,network))
  }

  private async execute(ctx: Invocation,command: string,folder: string,full: boolean,network: boolean) {
    const args = full ? ['/usr/bin/python3','-I','-S',guard,command,base,...this.permissions.protectedPaths]
      : await this.isolate(folder,command,network,ctx)
    await ctx.wait()
    if (canonical(folder) !== folder) throw new Rejected('permissions.pathChanged')
    const [executable, ...argv] = args
    if (!executable || !existsSync(executable)) throw new Rejected('shell.sandboxUnavailable')
    const env = { PATH: process.env.PATH, LANG: process.env.LANG, HOME: full ? homedir() : '/tmp' }
    return new Promise<string>((resolve, reject) => {
      const child = spawn(executable, argv, { signal: ctx.signal, env, cwd: folder })
      child.stdin.end()
      let output = ''
      const append = (data: Buffer) => { output = (output + data.toString()).slice(-65536) }
      child.stdout.on('data', append)
      child.stderr.on('data', append)
      child.on('error', () => reject(new Rejected('shell.startFailed')))
      child.on('close', code => {
        if (full && code === 125) reject(new Rejected('shell.protectionUnavailable'))
        else if (!full && output.startsWith('bwrap:')) reject(new Rejected('shell.sandboxUnavailable'))
        else resolve(JSON.stringify({ code, output }))
      })
    })
  }

  private async isolate(folder: string, command: string, network: boolean, ctx: Invocation) {
    const args = ['/usr/bin/bwrap','--unshare-all','--die-with-parent','--new-session',
      '--ro-bind','/usr','/usr','--symlink','usr/bin','/bin','--symlink','usr/lib','/lib',
      '--symlink','usr/lib64','/lib64','--dev','/dev','--tmpfs','/tmp']
    const root = dirname(this.home.app)
    const { blocked, names } = this.permissions.shellMask(ctx.agent.id)
    if ([...blocked].some(dir => within(dir,folder))) throw new Rejected('permissions.protectedFolder')
    const writable = within(this.home.worktrees,folder) || (!within(base,folder) && !within(root,folder))
    blocked.add(root)
    blocked.add(base)
    if (network) {
      args.push('--share-net')
      for (const path of ['/etc/resolv.conf','/etc/hosts','/etc/nsswitch.conf','/etc/ssl/certs']) {
        if (existsSync(path)) args.push('--ro-bind',path,path)
      }
    }
    const mount = ['/','/usr','/tmp','/etc','/bin','/lib','/lib64'].some(path => path === folder) ? '/work' : folder
    args.push(writable ? '--bind' : '--ro-bind',folder,mount,'--chdir',mount)
    let scanned = 0
    const mask = async (dir: string, dest: string) => {
      let entries
      try {
        entries = readdirSync(dir, { withFileTypes: true })
      } catch {
        if (dir === folder) throw new Rejected('permissions.denied')
        args.push('--tmpfs',dest,'--remount-ro',dest)
        return
      }
      for (const entry of entries) {
        if (++scanned % 128 === 0) await setImmediate(undefined, { signal: ctx.signal })
        if (entry.isSymbolicLink()) continue
        const file = join(dir,entry.name)
        const target = join(dest,entry.name)
        const hidden = blocked.has(file) || names.has(entry.name) ||
          (entry.name.includes('.') && [...names].some(name => entry.name.startsWith(name + '.'))) ||
          (entry.isFile() && (statSync(file,{ throwIfNoEntry:false })?.nlink ?? 0) > 1)
        if (hidden) {
          if (entry.isDirectory()) args.push('--tmpfs',target,'--remount-ro',target)
          else args.push('--ro-bind','/dev/null',target)
        } else if (entry.isDirectory()) await mask(file, target)
      }
    }
    await mask(folder,mount)
    args.push('--','/bin/sh','-c',command)
    return args
  }
}
