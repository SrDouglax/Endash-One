import type { ModelMessage, ToolSet } from 'ai'
import type { Json, Output } from '@endash/plugin-sdk'
import type { Agent, PermissionRequest } from '@endash/protocol'

export type Answer = Output<'provider'>
export interface Invocation {
  agent: Agent
  signal: AbortSignal
  taskId: string
  messages: ModelMessage[]
  tools: ToolSet
  readOnly: boolean
  delta(text: string): void
  authorize(action: PermissionRequest['action'], target: string, scope?: Pick<PermissionRequest, 'cwd' | 'network'>): Promise<boolean>
  activity(tool: string, id: string, done?: boolean): void
  wait(): Promise<void>
  delegate(input: Record<string, Json>): Promise<Json>
  question(question: string, to?: string): Promise<Json>
  remove(id: string): void
}
