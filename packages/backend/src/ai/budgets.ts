import type { Preset, TaskAccount, UsageLimits } from '@endash/protocol'
import { plans } from '../core/usage.js'
import { Rejected } from './errors.js'

type Allocation = Pick<TaskAccount, 'unit' | 'budget' | 'budgetMode' | 'sharedBudgetTaskId'>

export class TaskBudgets {
  private readonly reviewable = new Set<string>()
  private readonly dependents = new Map<string, Set<TaskAccount>>()

  constructor(private readonly task: (id: string) => TaskAccount) {}

  allocate(provider: string, preset: Preset | undefined, parentTask: string | null, settings: UsageLimits): Allocation {
    const unit = plans.has(provider) ? 'percent' : 'tokens'
    const parent = parentTask ? this.task(parentTask) : null
    if (parent && (parent.closed || parent.level === 'overBudget')) throw new Rejected('usage.heavyActionBlocked')
    const sameUnit = parent && parent.unit === unit && (unit === 'tokens' || parent.provider === provider)
    const owner = sameUnit ? this.owner(parent) : null
    const available = owner?.remaining ?? null
    if (available !== null && available <= 0) throw new Rejected('usage.insufficient')
    if (preset === 'unlimited') {
      return { unit, budgetMode: 'unlimited', budget: null, sharedBudgetTaskId: owner?.taskId ?? null }
    }
    if (!preset || (parent && available === null)) {
      return { unit, budgetMode: 'global', budget: null, sharedBudgetTaskId: null }
    }
    const amount = settings.presets[unit][preset]
    return { unit, budgetMode: 'fixed', budget: Math.min(amount, available ?? amount), sharedBudgetTaskId: null }
  }

  private owner(task: TaskAccount) {
    if (task.sharedBudgetTaskId) return this.task(task.sharedBudgetTaskId)
    return task.budget !== null ? task : null
  }

  *sharing(task: TaskAccount) {
    for (const child of this.dependents.get(task.taskId) ?? []) {
      if (child.sharedBudgetTaskId) yield child
    }
  }

  syncParent(task: TaskAccount) {
    if (!task.parentTask || task.budgetMode === 'global') return
    const owner = this.owner(this.task(task.parentTask))
    if (!owner) return
    const children = this.dependents.get(owner.taskId) ?? new Set<TaskAccount>()
    if (task.closed) children.delete(task)
    else children.add(task)
    if (children.size) this.dependents.set(owner.taskId, children)
    else this.dependents.delete(owner.taskId)
    this.update(owner)
  }

  review(task: TaskAccount, enabled: boolean) {
    if (enabled && task.parentTask && task.budget !== null) this.reviewable.add(task.taskId)
    else this.reviewable.delete(task.taskId)
    this.update(task)
  }

  exhausted(task: TaskAccount) {
    return this.reviewable.has(task.taskId) && (task.spent ?? 0) >= (task.budget ?? Infinity)
  }

  update(task: TaskAccount) {
    if (task.budget === null) return
    task.reserved = 0
    const children = this.dependents.get(task.taskId)
    for (const child of children ?? []) {
      if (child.budget !== null) task.reserved += Math.max(0, child.budget - (child.spent ?? 0))
    }
    const left = Number((task.budget - (task.spent ?? 0)).toPrecision(14))
    task.remaining = left - task.reserved
    task.level = this.exhausted(task)
      ? 'warning'
      : left < -task.budget * 0.05
        ? 'overBudget'
        : left <= 0
          ? 'finishNow'
          : left / task.budget <= 0.2
            ? 'warning'
            : 'normal'
    for (const child of this.sharing(task)) {
      child.remaining = task.remaining
      child.level = task.level
    }
  }
}
