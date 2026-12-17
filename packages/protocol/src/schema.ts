import { z } from 'zod'

export interface Connection {
  url: string
  token: string
}

export const subprotocol = 'endash.v1'

const sequence = z.int().nonnegative()
const eventFields = {
  id: z.uuid(),
  sequence: sequence.positive(),
  timestamp: z.iso.datetime(),
  agentId: z.string().min(1).optional(),
}

export const eventSchema = z.discriminatedUnion('type', [
  z.strictObject({
    ...eventFields,
    type: z.literal('server.started'),
    payload: z.strictObject({ version: z.string() }),
  }),
  z.strictObject({
    ...eventFields,
    type: z.literal('server.stopped'),
    payload: z.strictObject({}),
  }),
])
export type BackendEvent = z.infer<typeof eventSchema>
type Draft<T> = T extends BackendEvent ? Omit<T, 'id' | 'sequence' | 'timestamp'> : never
export type EventDraft = Draft<BackendEvent>

export const methods = {
  ping: {
    params: z.strictObject({}),
    result: z.literal('pong'),
  },
  'server.info': {
    params: z.strictObject({}),
    result: z.strictObject({
      version: z.string(),
      startedAt: z.iso.datetime(),
      starts: z.int().positive(),
      sequence,
    }),
  },
  'events.subscribe': {
    params: z.strictObject({ after: sequence }),
    result: z.strictObject({ sequence }),
  },
}

export type Method = keyof typeof methods
export type Params<M extends Method> = z.infer<(typeof methods)[M]['params']>
export type Result<M extends Method> = z.infer<(typeof methods)[M]['result']>

const jsonrpc = z.literal('2.0')
const id = z.union([z.int(), z.string(), z.null()])
export const requestSchema = z.strictObject({
  jsonrpc,
  id: id.optional(),
  method: z.string(),
  params: z.union([z.record(z.string(), z.unknown()), z.array(z.unknown())]).optional(),
})
export const responseSchema = z.union([
  z.strictObject({ jsonrpc, id, result: z.json() }),
  z.strictObject({
    jsonrpc,
    id,
    error: z.strictObject({ code: z.int(), message: z.string(), data: z.json().optional() }),
  }),
])
export const notificationSchema = z.strictObject({
  jsonrpc,
  method: z.literal('event'),
  params: eventSchema,
})
export type Request = z.infer<typeof requestSchema>
export type Response = z.infer<typeof responseSchema>
export type EventNotification = z.infer<typeof notificationSchema>
