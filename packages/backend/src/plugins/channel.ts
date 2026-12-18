import { z } from 'zod'
import { identifier, manifestSchema } from '@endash/plugin-sdk'

export const request = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('start'), id: z.int(), manifest: manifestSchema,
    source: z.string(), data: z.record(z.string(), z.json()),
  }),
  z.strictObject({ type: z.literal('invoke'), id: z.int(), handler: identifier, input: z.json() }),
])
export const response = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('result'), id: z.int(), value: z.json() }),
  z.strictObject({ type: z.literal('error'), id: z.int() }),
  z.strictObject({ type: z.literal('emit'), event: identifier, payload: z.record(z.string(), z.json()) }),
  z.strictObject({ type: z.literal('set'), key: identifier, value: z.json() }),
  z.strictObject({ type: z.literal('log'), message: z.string().max(1024) }),
])
export type Request = z.infer<typeof request>
export type Response = z.infer<typeof response>
export type Effect = Exclude<Response, { id: number }>
