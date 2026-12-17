import {
  methods, notificationSchema, responseSchema, subprotocol,
  type BackendEvent, type Connection, type Method, type Params, type Result,
} from './schema.js'

export type Status = 'connecting' | 'connected' | 'disconnected'

interface Pending {
  resolve(value: unknown): void
  reject(error: Error): void
}

interface Subscription {
  after: number
  receive(event: BackendEvent): void
}

export class Client {
  private socket?: WebSocket
  private opening?: Promise<void>
  private retry?: ReturnType<typeof setTimeout>
  private delay = 250
  private nextId = 0
  private pending = new Map<number, Pending>()
  private subscription?: Subscription

  constructor(
    private readonly connection: Connection,
    private readonly onStatus?: (status: Status) => void,
  ) {}

  connect(): Promise<void> {
    if (this.opening) return this.opening
    clearTimeout(this.retry)
    this.onStatus?.('connecting')
    const { url, token } = this.connection
    const socket = new WebSocket(url, [subprotocol, 'token.' + token])
    this.socket = socket
    this.opening = new Promise<void>((resolve, reject) => {
      socket.onerror = () => socket.close()
      socket.onopen = async () => {
        try {
          if (this.subscription) await this.resume(this.subscription)
          if (socket !== this.socket) return
          this.delay = 250
          this.onStatus?.('connected')
          resolve()
        } catch {
          socket.close()
        }
      }
      socket.onmessage = ({ data }) => {
        if (socket !== this.socket) return
        try {
          this.handle(JSON.parse(data))
        } catch {
          socket.close(4000, 'Invalid message')
        }
      }
      socket.onclose = () => {
        reject(new Error('Connection closed'))
        if (socket !== this.socket) return
        this.retry = setTimeout(() => {
          this.connect().catch(() => {})
        }, this.delay)
        this.delay = Math.min(10000, this.delay * 2)
        this.reset()
      }
    })
    return this.opening
  }

  close(): void {
    clearTimeout(this.retry)
    this.socket?.close()
    this.reset()
  }

  private reset(): void {
    this.socket = undefined
    this.opening = undefined
    for (const pending of this.pending.values()) pending.reject(new Error('Connection closed'))
    this.pending.clear()
    this.onStatus?.('disconnected')
  }

  async call<M extends Method>(method: M, params: Params<M>): Promise<Result<M>> {
    const socket = this.socket
    if (socket?.readyState !== WebSocket.OPEN) throw new Error('Disconnected')
    const id = ++this.nextId
    const message = JSON.stringify({ jsonrpc: '2.0', id, method, params: methods[method].params.parse(params) })
    const value = await new Promise<unknown>((resolve, reject) => {
      socket.send(message)
      this.pending.set(id, { resolve, reject })
    })
    return methods[method].result.parse(value) as Result<M>
  }

  async subscribe(after: number, receive: Subscription['receive']): Promise<void> {
    if (this.subscription) throw new Error('Already subscribed')
    const subscription = { after, receive }
    this.subscription = subscription
    try {
      await this.resume(subscription)
    } catch (error) {
      this.subscription = undefined
      throw error
    }
  }

  private async resume({ after }: Subscription): Promise<void> {
    await this.call('events.subscribe', { after })
  }

  private handle(message: unknown): void {
    const notification = notificationSchema.safeParse(message)
    if (notification.success) {
      const event = notification.data.params
      const current = this.subscription
      if (current && event.sequence > current.after) {
        current.receive(event)
        current.after = event.sequence
      }
      return
    }
    const reply = responseSchema.parse(message)
    if (typeof reply.id !== 'number') return
    const pending = this.pending.get(reply.id)
    if (!pending) return
    this.pending.delete(reply.id)
    if ('error' in reply) pending.reject(Object.assign(new Error(reply.error.message), reply.error))
    else pending.resolve(reply.result)
  }
}
