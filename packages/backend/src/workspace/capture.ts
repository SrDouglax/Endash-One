import { randomUUID, createHash } from 'node:crypto'
import { constants, copyFileSync, existsSync, lstatSync, readdirSync, openSync, readSync, closeSync, unlinkSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Home } from '../home.js'
import type { Agent } from '@endash/protocol'
import type { PermissionEngine } from '../core/permissions.js'
import { credentialFile } from '../privacy.js'
import { within } from '../ai/graph.js'

type Snapshot = { id:string; hash:string }
export type Difference = { path:string; id:string; existed:boolean; hash:string }

function hash(path:string) {
  const fd = openSync(path,'r')
  const buffer = Buffer.alloc(65536)
  const digest = createHash('sha256')
  try {
    let length
    while ((length = readSync(fd,buffer))) digest.update(buffer.subarray(0,length))
    return digest.digest('hex')
  } finally { closeSync(fd) }
}

export class Capture {
  private readonly before = new Map<string,Snapshot>()

  constructor(private readonly home: Home,private readonly permissions: PermissionEngine,
    private readonly agent: Agent,private readonly folder: string) {}

  private *files(dir:string): Generator<string> {
    for (const item of readdirSync(dir,{ withFileTypes:true })) {
      if (item.isSymbolicLink() || credentialFile(item.name) || ['.git','node_modules','.cache','.codex','.t3','.claude'].includes(item.name)) continue
      const path = join(dir,item.name)
      if (this.permissions.protectedPaths.some(root => within(root,path)) || this.permissions.sensitive(path)) continue
      if (!within(this.home.worktrees,path) &&
        this.permissions.check({ agentId:this.agent.id,action:'read',target:path }) !== 'allow') continue
      if (item.isDirectory()) yield* this.files(path)
      if (item.isFile() && lstatSync(path).nlink === 1) yield path
    }
  }

  private eligible() {
    return within(this.home.worktrees,this.folder) || (within(this.agent.folder,this.folder) &&
      !within(this.folder,homedir()) && !within(this.folder,this.home.state))
  }

  begin() {
    if (!this.eligible()) return
    for (const path of this.files(this.folder)) {
      const id = randomUUID()
      const destination = join(this.home.checkpoints,id)
      copyFileSync(path,destination,constants.COPYFILE_FICLONE)
      this.before.set(path,{ id,hash:hash(destination) })
    }
  }

  *changes(): Generator<Difference> {
    if (!this.eligible()) return
    if (existsSync(this.folder)) for (const path of this.files(this.folder)) {
      const prior = this.before.get(path)
      this.before.delete(path)
      const current = hash(path)
      if (prior?.hash === current) {
        unlinkSync(join(this.home.checkpoints,prior.id))
      } else yield { path,id:prior?.id ?? randomUUID(),existed:!!prior,hash:current }
    }
    for (const [path,prior] of this.before) {
      if (!existsSync(path)) yield { path,id:prior.id,existed:true,hash:'deleted' }
    }
  }
}
