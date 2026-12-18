import { randomUUID } from 'node:crypto'
import type { BudgetDecision, BudgetRequest, PendingDecision } from '@endash/protocol'
import type { EventBus } from '../events.js'
import { scrub } from '../privacy.js'
import type { Graph } from './graph.js'
import type { Ledger } from './ledger.js'
import { Rejected } from './errors.js'

type Response = Pick<BudgetDecision, 'actor' | 'decision' | 'amount' | 'cause'>
type Review = (data: PendingDecision, signal: AbortSignal) => Promise<void>
type Pending = { data: PendingDecision; done: Promise<void>; resolve(response: Response): void }

export class BudgetDecisions {
  private readonly requests = new Map<string, { requestId: string; request: BudgetRequest }>()
  private readonly pending = new Map<string, Pending>()

  constructor(
    private readonly ledger: Ledger,
    private readonly graph: Graph,
    private readonly events: EventBus,
  ) {}

  request(taskId: string, input: BudgetRequest) {
    const { agentId, parentTask, level, budget } = this.ledger.task(taskId)
    if (!parentTask || budget === null || level !== 'warning' || this.pending.has(taskId))
      throw new Rejected('usage.requestUnavailable')
    if (this.requests.has(taskId)) throw new Rejected('usage.alreadyRequested')
    const parentId = this.ledger.task(parentTask).agentId
    const requestId = randomUUID()
    const request = {
      reason: scrub(input.reason).slice(0, 400),
      remainingWork: scrub(input.remainingWork).slice(0, 800),
    }
    this.events.publish({
      type: 'usage.requested',
      agentId,
      payload: { taskId, agentId, parentId, parentTask, requestId, request },
    })
    this.requests.set(taskId, { requestId, request })
    return { requestId }
  }

  grant(taskId: string, amount: number, unit: BudgetDecision['unit'], parent?: string) {
    const task = this.ledger.grant(taskId, amount, unit, parent)
    this.pending.get(taskId)?.resolve({ actor: parent ? 'parent' : 'user', decision: 'grant', amount, cause: 'answer' })
    this.requests.delete(taskId)
    return task
  }

  answer(data: PendingDecision, requestId: string, decision: 'grant' | 'finish', amount?: number) {
    const entry = this.pending.get(data.taskId)
    if (entry?.data !== data || data.requestId !== requestId || Date.now() >= Date.parse(data.deadline))
      throw new Rejected('usage.requestExpired')
    if (decision === 'grant') {
      if (!amount || amount > data.available) throw new Rejected('usage.invalidGrant')
      const child = this.ledger.task(data.taskId)
      const grant = Math.min(amount, this.ledger.available(child))
      if (grant <= (child.spent ?? 0) - data.budget) throw new Rejected('usage.insufficient')
      this.grant(data.taskId, grant, data.unit, data.parentTask)
    } else entry.resolve({ actor: 'parent', decision: 'finish', cause: 'answer' })
    return true
  }

  close(taskId: string) {
    this.pending.get(taskId)?.resolve({ actor: 'system', decision: 'cancel', cause: 'stopped' })
    this.requests.delete(taskId)
  }

  wait(taskId: string, signal: AbortSignal, task: string, actions: string[], review: Review) {
    const prior = this.pending.get(taskId)
    if (prior) return prior.done
    const child = this.ledger.task(taskId)
    const { agentId, parentTask, budget, provider, unit, spent } = child
    if (!parentTask || !unit || !provider || budget === null || spent === null) return
    const parentId = this.ledger.task(parentTask).agentId
    const note = this.requests.get(taskId)
    const ref = { agentId, taskId, parentTask, parentId, requestId: note?.requestId ?? randomUUID() }
    const available = this.ledger.available(child)
    const timeout = this.ledger.policy.settings.decisionTimeoutMs
    const data: PendingDecision = {
      ...ref,
      task: scrub(task).slice(0, 1000),
      provider,
      unit,
      budget,
      spent,
      available,
      completed: this.completed(agentId, taskId),
      remainingWork:
        note?.request.remainingWork ?? (actions.length ? scrub(actions.join(', ')) : scrub(task)).slice(0, 800),
      request: note?.request ?? null,
      deadline: new Date(Date.now() + timeout).toISOString(),
    }
    const controller = new AbortController()
    let resolve!: () => void
    const promise = new Promise<void>((done) => {
      resolve = done
    })
    const stop = () => this.close(taskId)
    const finish = (cause: BudgetDecision['cause']) => entry.resolve({ actor: 'system', decision: 'finish', cause })
    const timer = setTimeout(() => finish('timeout'), timeout)
    const entry: Pending = {
      data,
      done: promise,
      resolve: (response) => {
        if (this.pending.get(taskId) !== entry) return
        clearTimeout(timer)
        signal.removeEventListener('abort', stop)
        this.pending.delete(taskId)
        this.requests.delete(taskId)
        controller.abort()
        const payload = { ...ref, unit, ...response }
        if (response.cause === 'timeout') this.events.publish({ type: 'usage.timeout', agentId, payload: ref })
        this.events.publish({ type: 'usage.decided', agentId, payload })
        this.message(data, 'usage.decided', payload)
        if (response.decision !== 'cancel' && this.ledger.exhausted(taskId)) this.ledger.finish(taskId)
        resolve()
      },
    }
    this.pending.set(taskId, entry)
    signal.addEventListener('abort', stop, { once: true })
    this.events.publish({ type: 'usage.decisionPending', agentId, payload: data })
    this.message(data, 'usage.decisionPending', data)
    if (available <= spent - budget) finish('insufficient')
    else {
      this.graph.status(agentId, 'waiting')
      void review(data, controller.signal).catch((error) => {
        if (error instanceof Rejected && ['usage.insufficient', 'usage.invalidGrant'].includes(error.key))
          finish('insufficient')
        else finish('unavailable')
      })
    }
    return promise
  }

  private completed(agentId: string, taskId: string) {
    const history = this.graph
      .context(agentId)
      .slice(-24)
      .filter((m) => m.taskId === taskId)
    return history
      .flatMap((m) => {
        if (m.role === 'assistant') return [m.content]
        if (m.role !== 'tool') return []
        try {
          const { tool } = JSON.parse(m.content)
          return typeof tool === 'string' && tool !== 'requestbudget' ? [tool] : []
        } catch {
          return []
        }
      })
      .join('\n')
      .slice(-1000)
  }

  private message(data: PendingDecision, type: string, payload: object) {
    const { parentId: agentId, parentTask: taskId } = data
    this.events.publish({
      type: 'agent.message',
      agentId,
      payload: { agentId, taskId, role: 'tool', content: JSON.stringify({ type, ...payload }) },
    })
  }
}
