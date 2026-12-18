import { sanitized } from '../events.js'
import { randomUUID } from 'node:crypto'
import { existsSync, lstatSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import type { Approval, PermissionRequest, Policy, Notice } from '@endash/protocol'
import type { Graph } from '../ai/graph.js'
import { within } from '../ai/graph.js'
import { notice, Rejected } from '../ai/errors.js'
import type { Home } from '../home.js'
import type { EventBus } from '../events.js'

export function canonical(path: string): string {
  const absolute = resolve(path)
  if (existsSync(absolute)) return realpathSync(absolute)
  if (lstatSync(absolute, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Rejected('permissions.invalidLink')
  return join(canonical(dirname(absolute)), basename(absolute))
}

const user = homedir()
const defaults = [
  '.ssh',
  '.aws',
  '.gnupg',
  '.password-store',
  '.local/share/keyrings',
  '.config/1Password',
  '.config/Bitwarden',
  '.mozilla',
  '.config/google-chrome',
  '.config/chromium',
  '.config/BraveSoftware',
]
export const persistence = [
  '.bashrc',
  '.bash_profile',
  '.bash_login',
  '.profile',
  '.zshenv',
  '.zprofile',
  '.zshrc',
  '.zlogin',
  '.pam_environment',
  '.config',
  '.local',
  '.gitconfig',
  '.git-credentials',
  '.npmrc',
  '.npm',
  '.npm-global',
  '.nvm',
  '.volta',
  '.bun',
  '.opencode',
  '.codex',
  '.claude',
  '.claude.json',
  '.gemini',
  '.ssh',
  '.gnupg',
  '.cargo',
  'bin',
  '.xsession',
  '.xinitrc',
].map((path) => join(user, path))
for (const path of (process.env.PATH ?? '').split(':')) {
  if (path.startsWith('/') && within(user, path)) persistence.push(path)
}
export const source = resolve(import.meta.dirname, '../../../..')

export class PermissionEngine {
  policy: Policy = { sensitive: [...defaults.map((path) => join(user, path)), '.env'], rules: [] }
  readonly protectedPaths: string[]

  constructor(
    private readonly graph: Graph,
    private readonly home: Home,
    private readonly events: EventBus,
  ) {
    this.protectedPaths = [
      '/run',
      home.state,
      home.logs,
      home.checkpoints,
      home.memory,
      join(home.app, '.git'),
      join(user, '.codex', 'auth.json'),
      join(user, '.claude', '.credentials.json'),
      '/proc',
      '/sys',
      '/dev',
    ]
    events.subscribe(0, (event) => {
      if (event.type === 'permissions.changed') this.policy = event.payload
    })
  }

  agent(id: string) {
    return this.graph.get(id)
  }

  configure(policy: Policy) {
    this.events.publish({ type: 'permissions.changed', payload: policy })
  }

  private absolute(value: string) {
    return canonical(value.startsWith('~/') ? join(user, value.slice(2)) : value)
  }

  sensitive(path: string) {
    return this.policy.sensitive.some((value) =>
      value.includes('/')
        ? within(this.absolute(value), path)
        : path.split('/').some((part) => part === value || part.startsWith(value + '.')),
    )
  }

  shellMask(agentId: string, full = false) {
    const ids = new Set<string>()
    let current: string | null = agentId
    while (current) {
      ids.add(current)
      current = this.graph.get(current).parent
    }
    const blocked = new Set(this.protectedPaths)
    const names = new Set<string>()
    for (const value of full ? [] : this.policy.sensitive) {
      if (value.includes('/')) blocked.add(this.absolute(value))
      else names.add(value)
    }
    for (const rule of this.policy.rules) {
      if (rule.kind !== 'folder' || rule.decision !== 'deny' || (rule.agentId && !ids.has(rule.agentId))) continue
      if (!rule.action || rule.action === 'write' || rule.action === 'read') blocked.add(this.absolute(rule.value))
    }
    return { blocked, names }
  }

  check(request: PermissionRequest): 'allow' | 'ask' | 'deny' {
    let agent = this.graph.get(request.agentId)
    const file = request.action === 'read' || request.action === 'write'
    const target = file ? resolve(agent.folder, request.target) : request.target
    let decision = this.decide({ ...request, target })
    while (agent.parent && decision !== 'deny') {
      agent = this.graph.get(agent.parent)
      const parent = this.decide({ ...request, target, agentId: agent.id })
      if (parent !== 'allow') decision = parent
    }
    return decision
  }

  private decide({ agentId, action, target, cwd, network }: PermissionRequest): 'allow' | 'ask' | 'deny' {
    const agent = this.graph.get(agentId)
    const file = action === 'write' || action === 'read'
    const path = file ? canonical(resolve(agent.folder, target)) : canonical(cwd ?? agent.folder)
    if (cwd && this.protectedPaths.some((dir) => within(dir, path))) return 'deny'
    if (file && this.protectedPaths.some((dir) => within(dir, path))) return 'deny'
    const layer = within(this.home.app, path)
    if (action === 'write' && !layer && (within(source, path) || within(dirname(this.home.app), path))) return 'deny'
    if (
      (file || cwd) &&
      (path.split('/').includes('.git') ||
        resolve(agent.folder, cwd ?? target)
          .split('/')
          .includes('.git'))
    )
      return 'deny'

    const stat = file && lstatSync(path, { throwIfNoEntry: false })
    if (stat && !stat.isDirectory() && (!stat.isFile() || stat.nlink > 1)) return 'deny'
    const rules = this.policy.rules.filter((rule) => {
      if ((rule.agentId && rule.agentId !== agentId) || (rule.action && rule.action !== action)) return false
      if (rule.kind === 'folder') return action !== 'network' && within(this.absolute(rule.value), path)
      if (rule.kind === 'command')
        return (
          action === 'execute' &&
          (target === rule.value ||
            (target.startsWith(rule.value + ' ') &&
              (rule.decision !== 'allow' ||
                (/^[\w./ -]+$/.test(target) && !/ (?:-c|--config|--exec-path)(?: |$)/.test(target)))))
        )
      if (action !== 'network') return false
      if (network) return rule.decision === 'deny'
      const host = new URL(target.includes('://') ? target : 'https://' + target).hostname
      return host === rule.value || host.endsWith('.' + rule.value)
    })
    if (rules.some((r) => r.decision === 'deny')) return 'deny'
    if (action === 'execute' && !cwd && agent.mode !== 'full') return 'ask'
    if ((action === 'write' || cwd) && persistence.some((root) => within(root, path)))
      return agent.mode === 'full' ? 'deny' : 'ask'
    if (agent.mode !== 'full' && (file || cwd) && this.sensitive(path)) return 'ask'
    if (rules.some((r) => r.decision === 'ask')) return 'ask'
    if (rules.length || agent.mode === 'full') return 'allow'
    if (agent.mode === 'folder' && action === 'execute' && within(path, user)) return 'ask'
    if (agent.mode === 'folder' && !layer && action !== 'network' && within(agent.folder, path)) return 'allow'
    if (agent.mode === 'read' && action === 'read') return 'allow'
    return 'ask'
  }
}

export class Inbox {
  private readonly requests = new Map<string, { approval: Approval; settle(value: boolean): void }>()

  constructor(private readonly events: EventBus) {
    const interrupted = new Map<string, string>()
    const unsubscribe = events.subscribe(0, (event) => {
      if (event.type === 'approval.requested') interrupted.set(event.payload.id, event.payload.agentId)
      if (event.type === 'approval.resolved') interrupted.delete(event.payload.id)
    })
    unsubscribe()
    for (const [id, agentId] of interrupted) {
      events.publish({ type: 'approval.resolved', agentId, payload: { id, allowed: false } })
    }
  }

  pending() {
    return [...this.requests.values()].map((item) => item.approval)
  }

  ask(request: PermissionRequest, signal: AbortSignal, label?: Notice): Promise<boolean> {
    signal.throwIfAborted()
    const id = randomUUID()
    const key = request.action === 'network' && request.network ? 'approval.shellNetwork' : 'approval.' + request.action
    const params = { target: request.target, ...(request.cwd ? { cwd: request.cwd } : {}) }
    const approval = sanitized({
      type: 'approval.requested' as const,
      payload: { ...request, id, notice: label ?? notice(key, params) },
    }).payload
    return new Promise((resolve) => {
      const abort = () => this.resolve(id, false)
      this.requests.set(id, {
        approval,
        settle: (value) => {
          signal.removeEventListener('abort', abort)
          resolve(value)
        },
      })
      signal.addEventListener('abort', abort, { once: true })
      this.events.publish({ type: 'approval.requested', agentId: request.agentId, payload: approval })
    })
  }

  resolve(id: string, allowed: boolean) {
    const entry = this.requests.get(id)
    if (!entry) throw new Rejected('approval.expired')
    this.requests.delete(id)
    this.events.publish({ type: 'approval.resolved', agentId: entry.approval.agentId, payload: { id, allowed } })
    entry.settle(allowed)
  }
}
