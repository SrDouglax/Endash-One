import { setImmediate, setTimeout } from 'node:timers/promises'
import { timingSafeEqual } from 'node:crypto'
import { once } from 'node:events'
import type { IncomingMessage } from 'node:http'
import { WebSocket, WebSocketServer } from 'ws'
import { subprotocol, type EventNotification, type Response } from '@endash/protocol'
import type { EventBus } from '../events.js'
import type { Logger } from '../logging.js'
import type { MethodRegistry, Session } from './registry.js'

export interface ServerOptions {
  origin: string
  token: string
  port: number
}

export interface ProtocolServer {
  listen(options: ServerOptions): Promise<string>
  close(): Promise<void>
}

export class LocalServer implements ProtocolServer {
  private server?: WebSocketServer

  constructor(
    private readonly registry: MethodRegistry,
    private readonly events: EventBus,
    private readonly log: Logger,
  ) {}

  async listen({ origin, token, port }: ServerOptions) {
    if (!/^[A-Za-z0-9_-]+$/.test(token)) throw new Error('Invalid local token')
    const expected = Buffer.from('token.' + token)
    const server = new WebSocketServer({
      host: '127.0.0.1',
      port,
      maxPayload: 9 * 1024 * 1024,
      verifyClient({ req }: { req: IncomingMessage }) {
        const protocols = req.headers['sec-websocket-protocol']?.split(',').map((p) => p.trim())
        if (req.headers.origin !== origin || !protocols?.includes(subprotocol)) return false
        const presented = Buffer.from(protocols.find((p) => p.startsWith('token.')) ?? '')
        return presented.length === expected.length && timingSafeEqual(presented, expected)
      },
      handleProtocols: () => subprotocol,
    })
    server.on('connection', (socket) => this.connect(socket))
    await once(server, 'listening')
    this.server = server
    server.on('error', () => this.log.error('WebSocket server failed'))
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Missing server address')
    return 'ws://127.0.0.1:' + address.port
  }

  private connect(socket: WebSocket) {
    let unsubscribe: (() => void) | undefined
    function send(value: EventNotification | Response | Response[]) {
      if (socket.readyState !== WebSocket.OPEN) return
      socket.send(JSON.stringify(value))
    }
    const session: Session = {
      subscribe: async (after) => {
        if (socket.readyState !== WebSocket.OPEN) return
        unsubscribe?.()
        const stream = this.events.stream(after, (params) => send({ jsonrpc: '2.0', method: 'event', params }))
        unsubscribe = stream.close
        let count = 0
        for (const event of stream.backlog()) {
          if (socket.readyState !== WebSocket.OPEN || unsubscribe !== stream.close) return
          send({ jsonrpc: '2.0', method: 'event', params: event })
          if (++count % 128 === 0) await setImmediate()
          while (socket.readyState === WebSocket.OPEN && socket.bufferedAmount > 1048576) await setTimeout(10)
        }
      },
    }
    socket.on('message', (data, binary) => {
      if (binary) return socket.close(1003, 'Expected JSON text')
      void this.registry
        .handle(data.toString(), session)
        .then((reply) => {
          if (reply) send(reply)
        })
        .catch(() => socket.close(1011))
    })
    socket.on('error', () => this.log.error('WebSocket connection failed'))
    socket.on('close', () => unsubscribe?.())
  }

  async close() {
    const server = this.server
    if (!server) return
    const closed = once(server, 'close')
    server.close()
    for (const socket of server.clients) socket.close(1001, 'Shutting down')
    const timeout = globalThis.setTimeout(() => {
      for (const socket of server.clients) socket.terminate()
    }, 1500)
    await closed
    clearTimeout(timeout)
  }
}
