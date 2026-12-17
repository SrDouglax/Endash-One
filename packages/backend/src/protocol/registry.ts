import {
  methods, requestSchema, type Method, type Params, type Result, type Response,
} from '@endash/protocol'

export interface Session {
  subscribe(after: number): void
}

type Handler<M extends Method> = (params: Params<M>, session: Session) => Result<M> | Promise<Result<M>>
type Dispatch = (params: unknown, session: Session, id: Response['id']) => Promise<Response>

function failure(code: number, message: string, id: Response['id'] = null): Response {
  return { jsonrpc: '2.0', id, error: { code, message } }
}

export interface MethodRegistry {
  register<M extends Method>(name: M, handler: Handler<M>): void
  handle(text: string, session: Session): Promise<Response | Response[] | undefined>
}

export class Registry implements MethodRegistry {
  private handlers = new Map<string, Dispatch>()

  register<M extends Method>(name: M, handler: Handler<M>): void {
    if (this.handlers.has(name)) throw new Error('Duplicate method ' + name)
    const schema = methods[name]
    this.handlers.set(name, async (input, session, id) => {
      const params = schema.params.safeParse(input)
      if (!params.success) return failure(-32602, 'Invalid params', id)
      const value = await handler(params.data as Params<M>, session)
      return { jsonrpc: '2.0', id, result: schema.result.parse(value) }
    })
  }

  private async dispatch(input: unknown, session: Session): Promise<Response | undefined> {
    const parsed = requestSchema.safeParse(input)
    if (!parsed.success) return failure(-32600, 'Invalid request')
    const { method, params, id } = parsed.data
    const handler = this.handlers.get(method)
    try {
      const reply = handler
        ? await handler(params ?? {}, session, id ?? null)
        : failure(-32601, 'Method not found', id)
      if (id !== undefined) return reply
    } catch {
      if (id !== undefined) return failure(-32603, 'Internal error', id)
    }
  }

  async handle(text: string, session: Session): Promise<Response | Response[] | undefined> {
    let input: unknown
    try {
      input = JSON.parse(text)
    } catch {
      return failure(-32700, 'Parse error')
    }
    if (!Array.isArray(input)) return this.dispatch(input, session)
    if (!input.length) return failure(-32600, 'Invalid request')
    const replies: Response[] = []
    for (const item of input) {
      const reply = await this.dispatch(item, session)
      if (reply) replies.push(reply)
    }
    if (replies.length) return replies
  }
}
