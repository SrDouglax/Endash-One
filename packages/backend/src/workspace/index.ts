import { Capture } from './capture.js'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, realpathSync, lstatSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import type { Agent, Workspace } from '@endash/protocol'
import type { EventBus } from '../events.js'
import type { Home } from '../home.js'
import type { ProtectedCore } from '../core/index.js'
import { canonical } from '../core/permissions.js'
import { within } from '../ai/graph.js'
import { notice, Rejected } from '../ai/errors.js'
import { Checkpoints } from './checkpoints.js'

const baseApp = resolve(import.meta.dirname,'../../../..')

function git(folder: string,...args: string[]) {
  return execFileSync('git',['-c','core.hooksPath=/dev/null','-c','core.fsmonitor=false',...args],{
    cwd:folder,encoding:'utf8',stdio:'pipe',env:{
      PATH:process.env.PATH,HOME:process.env.HOME,GIT_LITERAL_PATHSPECS:'1',GIT_TERMINAL_PROMPT:'0',
      GIT_AUTHOR_NAME:'Endash One',GIT_AUTHOR_EMAIL:'app@endash.local',
      GIT_COMMITTER_NAME:'Endash One',GIT_COMMITTER_EMAIL:'app@endash.local',
    },
  }).trimEnd()
}

export class Workspaces {
  private readonly leases = new Map<string,Workspace>()
  readonly checkpoints: Checkpoints

  constructor(private readonly home: Home, private readonly core: ProtectedCore, private readonly events: EventBus) {
    this.checkpoints = new Checkpoints(home,events)
    events.subscribe(0,event => {
      if (event.type !== 'workspace.changed') return
      const slot = this.slot(event.payload)
      for (const prior of this.leases.values()) {
        if (this.slot(prior) === slot) this.leases.delete(prior.id)
      }
      this.leases.set(event.payload.id,event.payload)
    })
  }

  list() { return [...this.leases.values()] }

  private slot(item: Workspace) {
    return relative(this.home.worktrees,item.folder).split('/')[0]
  }

  private save(workspace: Workspace) {
    this.events.publish({ type:'workspace.changed',agentId:workspace.agentId,payload:workspace })
    return workspace
  }

  private repo(folder: string) {
    let dir = folder
    while (!existsSync(join(dir,'.git','HEAD')) && !lstatSync(join(dir,'.git'),{ throwIfNoEntry:false })?.isFile()) {
      if (dir === dirname(dir)) return
      dir = dirname(dir)
    }
    if (within(baseApp,dir) || within(dir,baseApp) || within(dirname(this.home.app),dir)) return
    return realpathSync(git(dir,'rev-parse','--show-toplevel'))
  }

  private active(taskId: string) {
    return this.list().find(item => item.taskId === taskId && item.state === 'active')
  }

  acquire(agent: Agent,taskId: string) {
    const prior = this.active(taskId)
    if (prior) {
      if (prior.agentId !== agent.id) throw new Rejected('workspace.occupied')
      return prior
    }
    const root = this.repo(agent.folder)
    if (!root) throw new Rejected('workspace.notRepository')
    const id = randomUUID()
    const base = git(root,'rev-parse','HEAD')
    const branch = 'endash/' + id
    const sub = relative(root,agent.folder)
    const pool = this.list().filter(item => item.root === root && existsSync(item.folder))
    const reusable = pool.find(item => {
      if (!['available','merged'].includes(item.state) || canonical(item.folder) !== item.folder) return false
      if (git(item.folder,'branch','--show-current') !== item.branch) return false
      const head = git(item.folder,'rev-parse','HEAD')
      if (item.state === 'available' && head !== item.base) return false
      if (item.state === 'merged' && git(root,'merge-base',head,base) !== head) return false
      return !git(item.folder,'status','--porcelain','--ignored')
    })
    if (!reusable && pool.filter(item => item.state === 'active').length >= 4) throw new Rejected('workspace.poolBusy')
    const dir = reusable ? git(reusable.folder,'rev-parse','--show-toplevel') : join(this.home.worktrees,id)
    if (!within(this.home.worktrees,dir) || canonical(dir) !== dir) throw new Rejected('workspace.invalidPool')
    if (reusable) {
      git(dir,'switch','-c',branch,base)
      this.leases.delete(reusable.id)
    } else git(root,'worktree','add','--no-checkout','-b',branch,dir,base)
    if (sub) {
      const literal = sub.replace(/[\\*?\[\]]/g,'\\$&')
      git(dir,'sparse-checkout','set','--no-cone','--','/' + literal + '/')
    } else if (reusable) git(dir,'sparse-checkout','disable')
    if (!reusable) git(dir,'checkout',branch)
    const folder = join(dir,sub)
    if (canonical(folder) !== folder) throw new Rejected('workspace.unsafePath')
    mkdirSync(folder,{ recursive:true })
    return this.save({ id,taskId,agentId:agent.id,folder,source:agent.folder,root,base,branch,state:'active' })
  }

  map(agent: Agent,taskId: string,path: string,write: boolean) {
    if (write && path.split('/').includes('.git')) throw new Rejected('workspace.unsafePath')
    if (!within(agent.folder,path) || !this.repo(agent.folder)) return path
    const lease = this.active(taskId) ?? (write ? this.acquire(agent,taskId) : undefined)
    if (!lease) return path
    const target = canonical(join(lease.folder,relative(agent.folder,path)))
    if (!within(lease.folder,target)) throw new Rejected('workspace.unsafePath')
    return target
  }

  async external<T>(agent:Agent,taskId:string,original:string,run:(folder:string) => Promise<T>) {
    const folder = this.map(agent,taskId,original,true)
    return this.checkpoints.exclusive(folder,async () => {
      const capture = new Capture(this.home,this.core.permissions,agent,folder)
      capture.begin()
      try { return await run(folder) }
      finally {
        for (const change of capture.changes()) this.checkpoints.capture(agent.id,taskId,change)
      }
    })
  }

  finish(taskId: string) {
    const lease = this.active(taskId)
    if (lease) this.release(lease.id)
  }

  release(id: string) {
    const lease = this.leases.get(id)
    if (!lease || !['active','pending','rejected'].includes(lease.state)) throw new Rejected('workspace.inactive')
    const folder = lease.folder
    if (git(folder,'branch','--show-current') !== lease.branch) throw new Rejected('workspace.branchChanged')
    if (git(folder,'status','--porcelain')) {
      git(folder,'add','-A','--','.')
      if (git(folder,'diff','--cached','--name-only')) git(folder,'commit','-m','Record task changes')
    }
    const state = git(folder,'rev-parse','HEAD') === lease.base ? 'available' : 'pending'
    return this.save({ ...lease,state })
  }

  async merge(id: string, signal: AbortSignal) {
    const lease = this.leases.get(id)
    if (lease?.state !== 'pending') throw new Rejected('workspace.notPending')
    const { root,branch,agentId,base } = lease
    const head = git(root,'rev-parse',branch)
    const target = git(root,'branch','--show-current')
    const current = git(root,'rev-parse','HEAD')
    if (!target || git(root,'status','--porcelain') || git(lease.folder,'status','--porcelain') ||
        git(root,'merge-base',current,base) !== base || git(root,'merge-base',head,base) !== base) {
      throw new Rejected('workspace.mergeConflict')
    }
    const approved = await this.core.approvals.ask({ agentId,action:'write',target:root },signal,
      notice('workspace.merge',{ branch, target, head, root, current }))
    if (this.leases.get(id) !== lease || git(lease.folder,'status','--porcelain') ||
        git(root,'branch','--show-current') !== target || git(root,'rev-parse','HEAD') !== current ||
        git(root,'status','--porcelain') || git(root,'rev-parse',branch) !== head) {
      throw new Rejected('workspace.mergeConflict')
    }
    if (!approved) {
      this.save({ ...lease,state:'rejected' })
      return false
    }
    try {
      let revision = head
      if (current !== base) {
        const tree = git(root,'merge-tree','--write-tree',current,head)
        revision = git(root,'commit-tree',tree,'-p',current,'-p',head,'-m','Merge approved task')
      }
      git(root,'merge','--ff-only','--no-overwrite-ignore',revision)
    } catch {
      throw new Rejected('workspace.mergeConflict')
    }
    this.save({ ...lease,state:'merged' })
    return true
  }

  async dependencies(id: string,signal: AbortSignal) {
    const lease = this.leases.get(id)
    if (lease?.state !== 'active') throw new Rejected('workspace.inactive')
    const { folder,agentId } = lease
    const target = 'pnpm install --offline --frozen-lockfile --ignore-scripts'
    const approved = await this.core.approvals.ask({ agentId,action:'execute',target,cwd:folder },signal)
    if (!approved || this.leases.get(id) !== lease) return false
    const store = execFileSync('pnpm',['store','path'],{ cwd:this.home.worktrees,encoding:'utf8' }).trim()
    execFileSync('pnpm',['install','--offline','--frozen-lockfile','--ignore-scripts','--ignore-pnpmfile',
      '--store-dir',dirname(store),'--package-import-method=auto'],{
      cwd:folder,stdio:'pipe',env:{ PATH:process.env.PATH,HOME:process.env.HOME,CI:'true' },
    })
    this.events.publish({ type:'workspace.prepared',agentId,payload:{ id } })
    return true
  }

  write(agent: Agent, path: string,content: string) {
    const target = canonical(resolve(agent.folder,path))
    if (target.split('/').includes('.git') || this.core.permissions.check({ agentId:agent.id,action:'write',target }) === 'deny') throw new Rejected('permissions.denied')
    return this.checkpoints.write(agent.id,'manual',target,content)
  }
}
