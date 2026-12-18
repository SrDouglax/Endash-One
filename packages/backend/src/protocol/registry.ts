import type { Logger } from '../logging.js'
import { Rejected } from '../ai/errors.js'
import { z } from 'zod'
import type { Extensions } from '../extensions/registry.js'
import {
  methods, requestSchema, type Method, type Params, type Result, type Response,
} from '@endash/protocol'

export interface Session {
  subscribe(after: number): Promise<void>
}

type Handler<M extends Method> = (params: Params<M>, session: Session) => Result<M> | Promise<Result<M>>

function failure(code: number, message: string, id: Response['id'] = null, params: Record<string, string | number> = {}): Response {
  return { jsonrpc: '2.0', id, error: { code, message, data: { key: message, params } } }
}

export interface MethodRegistry {
  register<M extends Method>(name: M, handler: Handler<M>): void
  handle(text: string, session: Session): Promise<Response | Response[] | undefined>
}

export class Registry implements MethodRegistry {
  constructor(private readonly extensions: Extensions,private readonly log:Logger) {}

  register<M extends Method>(name: M, handler: Handler<M>): void {
    const schema = methods[name]
    this.extensions.add('method', {
      owner: 'core', id: name, declaration: { kind: 'method', id: name, params: {} },
      async invoke(input, session) {
        if (!session) throw new Error('Client session required')
        const params = schema.params.parse(input)
        const value = await handler(params as Params<M>, session)
        return schema.result.parse(value)
      },
    })
  }

  private async dispatch(input: unknown, session: Session): Promise<Response | undefined> {
    const parsed = requestSchema.safeParse(input)
    if (!parsed.success) return failure(-32600, 'rpc.invalidRequest')
    const { method, params, id } = parsed.data
    const handler = this.extensions.get('method', method)
    try {
      if (!handler) return id === undefined ? undefined : failure(-32601, 'rpc.unknownMethod', id)
      const result = await handler.invoke(z.record(z.string(), z.json()).parse(params ?? {}), session)
      if (id !== undefined) return { jsonrpc: '2.0', id, result }
    } catch (error) {
      if (id === undefined) return
      if (error instanceof Rejected) return failure(-32000, error.key, id, error.params)
      if (error instanceof z.ZodError) return failure(-32602, 'rpc.invalidParams', id)
      this.log.error(error instanceof Error ? error.stack ?? error.name : 'rpc.internalError')
      return failure(-32603, 'rpc.internalError', id)
    }
  }

  async handle(text: string, session: Session): Promise<Response | Response[] | undefined> {
    let input: unknown
    try {
      input = JSON.parse(text)
    } catch {
      return failure(-32700, 'rpc.parseError')
    }
    if (!Array.isArray(input)) return this.dispatch(input, session)
    if (!input.length) return failure(-32600, 'rpc.invalidRequest')
    const replies: Response[] = []
    for (const item of input) {
      const reply = await this.dispatch(item, session)
      if (reply) replies.push(reply)
    }
    if (replies.length) return replies
  }
}
