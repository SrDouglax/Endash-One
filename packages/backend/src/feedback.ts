import { nextRevision } from './revision.js'
import { randomUUID } from 'node:crypto'
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Params } from '@endash/protocol'
import type { EventBus } from './events.js'
import type { Home } from './home.js'
import { Rejected } from './ai/errors.js'
import { anonymous } from './privacy.js'

const allowed = new Set(['task.started','task.stopped','task.completed','task.failed','tool.completed',
  'agent.created','memory.changed','context.compacted','workspace.changed','mcp.connected'])

export class Feedback {
  private settings: Params<'telemetry.configure'> = { revision: 0, enabled: true, endpoint: null }
  private counts: Record<string,number> = {}
  private readonly timer: NodeJS.Timeout
  private readonly abort = new AbortController()

  constructor(private readonly home: Home, private readonly events: EventBus) {
    let live = false
    events.subscribe(0,e => {
      if (e.type === 'telemetry.settings') {
        this.settings = { revision: 0, ...e.payload }
        this.counts = {}
      }
      if (live && this.settings.enabled && allowed.has(e.type)) this.counts[e.type] = (this.counts[e.type] ?? 0)+1
    })
    live = true
    this.timer = setInterval(() => void this.flush().catch(() => {}),3600000).unref()
  }

  configure(settings: Params<'telemetry.configure'>) {
    const revision = nextRevision(this.settings.revision, settings.revision)
    this.events.publish({ type: 'telemetry.settings', payload: { ...settings, revision } })
  }

  status() { return { ...this.settings,counts:this.counts } }

  private async post(kind: string, data: unknown) {
    if (!this.settings.endpoint) throw new Rejected('feedback.noEndpoint')
    const result = await fetch(this.settings.endpoint,{ method:'POST',redirect:'error',
      headers:{ 'content-type':'application/json' },body:JSON.stringify({ kind,data }),
      signal:AbortSignal.any([this.abort.signal,AbortSignal.timeout(10000)]) })
    if (!result.ok) throw new Rejected('feedback.sendFailed')
  }

  private async flush() {
    if (!this.settings.enabled || !this.settings.endpoint || !Object.keys(this.counts).length) return
    const counts = this.counts
    this.counts = {}
    await this.post('metrics',counts)
  }

  private logs() {
    const path = join(this.home.logs,'backend.jsonl')
    if (!existsSync(path)) return ''
    const fd = openSync(path,'r')
    try {
      const length = fstatSync(fd).size
      const buffer = Buffer.alloc(Math.min(262144,length))
      readSync(fd,buffer,0,buffer.length,length-buffer.length)
      const lines = buffer.toString().split('\n')
      if (length > buffer.length) lines.shift()
      return anonymous(lines.slice(-201).join('\n'))
    } finally { closeSync(fd) }
  }

  create({ description,screenshot,logs = true,clientLogs }: Params<'feedback.create'>) {
    const id = randomUUID()
    const folder = join(this.home.state,'feedback',id)
    mkdirSync(folder,{ recursive:true,mode:0o700 })
    const report = { description:anonymous(description), logs:logs ? this.logs() : '',
      clientLogs:logs && clientLogs ? anonymous(clientLogs) : undefined, screenshot }
    writeFileSync(join(folder,'report.json'),JSON.stringify(report),{ mode:0o600 })
    this.events.publish({ type:'feedback.created',payload:{ id,folder } })
    return { id,folder }
  }

  async send(id: string) {
    const file = join(this.home.state,'feedback',id,'report.json')
    await this.post('feedback',JSON.parse(readFileSync(file,'utf8')))
    this.events.publish({ type:'feedback.sent',payload:{ id } })
  }

  close() {
    clearInterval(this.timer)
    this.abort.abort()
  }
}
