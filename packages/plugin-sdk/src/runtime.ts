import { z } from 'zod'
import type { Permission } from './manifest.js'

const args = z.record(z.string(), z.json())
const text = z.string()
export const operations = {
  provider: {
    input: z.strictObject({ model: text, messages: z.array(z.object({ role: text, content: text })) }),
    output: z.strictObject({ content: text, usage: args.optional(), calls: z.array(z.strictObject({
      id: text, name: text, input: args,
    })).optional() }),
  },
  tool: { input: args, output: z.json() },
  method: { input: args, output: z.json() },
  retriever: {
    input: z.strictObject({ query: text, limit: z.int().positive() }),
    output: z.array(z.strictObject({ id: text, text, score: z.number() })),
  },
  importer: {
    input: z.strictObject({ format: text, content: text }),
    output: z.array(z.strictObject({ path: text, content: text })),
  },
  mcp: { input: z.strictObject({ tool: text, arguments: args }), output: z.json() },
  command: { input: args, output: z.json() },
}

export type Operation = keyof typeof operations
export type Input<K extends Operation> = z.infer<(typeof operations)[K]['input']>
export type Output<K extends Operation> = z.infer<(typeof operations)[K]['output']>
export type Json = z.infer<ReturnType<typeof z.json>>
export interface PluginContext {
  readonly id: string
  readonly permissions: readonly Permission[]
  emit?(event: string, payload: Record<string, Json>): void
  log?(message: string): void
  storage?: {
    get(key: string): Json | undefined
    set(key: string, value: Json): void
  }
}

export type Handler<K extends Operation> =
  (input: Input<K>, context: PluginContext) => Output<K> | Promise<Output<K>>

export interface Plugin {
  activate?(context: PluginContext): void | Promise<void>
  handlers?: Record<string, { [K in Operation]: Handler<K> }[Operation]>
}

export const definePlugin = <T extends Plugin>(plugin: T): T => plugin
export const defineHandler = <K extends Operation>(kind: K, handler: Handler<K>): Handler<K> => handler
