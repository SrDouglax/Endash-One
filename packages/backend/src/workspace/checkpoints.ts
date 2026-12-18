import { createHash, randomUUID } from 'node:crypto'
import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Difference } from './capture.js'
import type { Checkpoint } from '@endash/protocol'
import type { EventBus } from '../events.js'
import type { Home } from '../home.js'
import { canonical } from '../core/permissions.js'
import { Rejected } from '../ai/errors.js'

function digest(path: string) {
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}

export class Checkpoints {
  private readonly records = new Map<string,Checkpoint>()
  private readonly writers = new Map<string,Promise<void>>()

  constructor(private readonly home: Home, private readonly events: EventBus) {
    events.subscribe(0,e => {
      if (e.type === 'checkpoint.created') this.records.set(e.payload.id,e.payload)
      if (e.type === 'checkpoint.restored') this.records.delete(e.payload.id)
    })
  }

  async exclusive<T>(folder: string, operation: () => Promise<T>): Promise<T> {
    const prior = this.writers.get(folder)
    let release!: () => void
    const next = new Promise<void>(resolve => { release = resolve })
    this.writers.set(folder,next)
    await prior
    try { return await operation() }
    finally {
      release()
      if (this.writers.get(folder) === next) this.writers.delete(folder)
    }
  }

  list(agentId: string) {
    return [...this.records.values()].filter(item => item.agentId === agentId)
  }

  private validate(path: string) {
    const stat = lstatSync(path,{ throwIfNoEntry:false })
    if (canonical(path) !== path || stat && (!stat.isFile() || stat.nlink > 1)) throw new Rejected('workspace.unsafePath')
  }

  write(agentId: string, taskId: string, path: string, content: string) {
    this.validate(path)
    const id = randomUUID()
    const target = join(this.home.checkpoints,id)
    const existed = existsSync(path)
    const payload = { agentId,taskId,id,path,existed,timestamp:new Date().toISOString() }
    mkdirSync(dirname(path),{ recursive:true })
    if (existed) copyFileSync(path,target,constants.COPYFILE_FICLONE)
    writeFileSync(target + '.sha256',createHash('sha256').update(content).digest('hex'))
    this.events.publish({ type:'checkpoint.created',agentId,payload })
    const temp = path + '.' + id
    writeFileSync(temp,content,{ flag:'wx',mode:existed ? lstatSync(path).mode : 0o600 })
    renameSync(temp,path)
    return payload
  }

  capture(agentId:string,taskId:string,{ hash,...item }: Difference) {
    writeFileSync(join(this.home.checkpoints,item.id+'.sha256'),hash)
    this.events.publish({ type:'checkpoint.created',agentId,
      payload:{ ...item,agentId,taskId,timestamp:new Date().toISOString() } })
  }

  undo(id: string) {
    const item = this.records.get(id)
    if (!item) throw new Rejected('checkpoint.unknown')
    const target = join(this.home.checkpoints,id)
    this.validate(item.path)
    if ((existsSync(item.path) ? digest(item.path) : 'deleted') !== readFileSync(target+'.sha256','utf8')) {
      throw new Rejected('checkpoint.conflict')
    }
    mkdirSync(dirname(item.path),{ recursive:true })
    if (item.existed) copyFileSync(target,item.path,constants.COPYFILE_FICLONE)
    else unlinkSync(item.path)
    this.events.publish({ type:'checkpoint.restored',agentId:item.agentId,payload:{ id } })
  }
}
