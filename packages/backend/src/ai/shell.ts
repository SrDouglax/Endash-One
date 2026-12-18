import { spawn } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { setImmediate } from 'node:timers/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import type { Home } from '../home.js'
import type { Invocation } from './contracts.js'
import { canonical, type PermissionEngine } from '../core/permissions.js'
import { within } from './graph.js'
import { Rejected } from './errors.js'

export class Shell {
  constructor(private readonly home: Home, private readonly permissions: PermissionEngine) {}

  async run(command: string, ctx: Invocation, cwd = '.') {
    const { id } = ctx.agent
    const folder = canonical(resolve(ctx.agent.folder, cwd))
    if (!within(ctx.agent.folder, folder)) throw new Rejected('agent.folderOutsideParent')
    const base = resolve(import.meta.dirname, '../../../..')
    const root = resolve(this.home.app, '..')
    if (folder === homedir() || within(folder, homedir())) throw new Rejected('shell.chooseFolder')
    if ([root,base,'/proc','/sys','/dev','/usr'].some(path => within(path, folder)) || folder === '/') {
      throw new Rejected('permissions.protectedFolder')
    }
    if (folder !== ctx.agent.folder && !await ctx.authorize('read', folder)) throw new Rejected('permissions.denied')
    if (!await ctx.authorize('execute', command)) throw new Rejected('permissions.denied')
    const args = ['--unshare-all','--die-with-parent','--new-session','--ro-bind','/usr','/usr',
      '--symlink','usr/bin','/bin','--symlink','usr/lib','/lib','--symlink','usr/lib64','/lib64',
      '--dev','/dev','--tmpfs','/tmp','--bind',folder,'/work','--chdir','/work']
    let scanned = 0
    const mask = async (dir: string, dest: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (++scanned % 128 === 0) await setImmediate(undefined, { signal: ctx.signal })
        const file = join(dir,entry.name)
        const target = join(dest,entry.name)
        if (entry.isSymbolicLink()) continue
        const blocked = file === root || file === base || ['.git','.cache'].includes(entry.name) ||
          this.permissions.check({ agentId: id, action: 'read', target: file }) !== 'allow' ||
          this.permissions.check({ agentId: id, action: 'write', target: file }) === 'deny'
        if (blocked) {
          if (entry.isDirectory()) args.push('--tmpfs',target,'--remount-ro',target)
          else args.push('--ro-bind','/dev/null',target)
        } else if (entry.isDirectory()) await mask(file, target)
      }
    }
    await mask(folder,'/work')
    await ctx.wait()
    if (canonical(folder) !== folder) throw new Rejected('permissions.pathChanged')
    if (!existsSync('/usr/bin/bwrap')) throw new Rejected('shell.sandboxUnavailable')
    args.push('--','/bin/sh','-c',command)
    return new Promise<string>((resolve, reject) => {
      const child = spawn('/usr/bin/bwrap', args, { signal: ctx.signal, env: { PATH: '/usr/bin:/bin', HOME: '/tmp' } })
      child.stdin.end()
      let output = ''
      const append = (data: Buffer) => { output = (output + data.toString()).slice(-65536) }
      child.stdout.on('data', append)
      child.stderr.on('data', append)
      child.on('error', () => reject(new Rejected('shell.startFailed')))
      child.on('close', code => {
        if (output.startsWith('bwrap:')) reject(new Rejected('shell.sandboxUnavailable'))
        else resolve(JSON.stringify({ code, output }))
      })
    })
  }
}
