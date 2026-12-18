import type { Upload } from '../store/composer.js'
import type { ModelMessage, ToolSet } from 'ai'
import type { Json, Output } from '@endash/plugin-sdk'
import type { Agent, BudgetRequest, PermissionRequest, PlanWindow } from '@endash/protocol'

export type Answer = Output<'provider'>
export interface Invocation {
  agent: Agent
  signal: AbortSignal
  taskId: string
  messages: ModelMessage[]
  files?: Upload[]
  tools: ToolSet
  readOnly: boolean
  nextActions: string[]
  mediatedBudget: boolean
  requestBudget(input: BudgetRequest): Json
  decideBudget?(requestId: string, decision: 'grant' | 'finish', amount?: number): boolean
  grant(childId: string, amount: number, unit: 'usd' | 'percent' | 'tokens'): Json
  reportWindows?(rows: PlanWindow[], baseline?: boolean): void
  overBudget(): boolean
  sensitiveOutput?: boolean
  reportUsage?(usage: NonNullable<Answer['usage']>): void
  compacted?: boolean
  refresh(): void
  delta(text: string): void
  authorize(
    action: PermissionRequest['action'],
    target: string,
    scope?: Pick<PermissionRequest, 'cwd' | 'network'>,
  ): Promise<boolean>
  activity(tool: string, id: string, done?: boolean): void
  wait(): Promise<void>
  delegate(input: Record<string, Json>): Promise<Json>
  question(question: string, to?: string): Promise<Json>
  remove(id: string): void
  link(from: string, to: string): void
  team(): Json
}
