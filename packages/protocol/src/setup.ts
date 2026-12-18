import { z } from 'zod'

const text = z.string().min(1)
const target = z.strictObject({ id: text })
const scope = target.partial()
const price = z.number().nonnegative().nullable()
export const catalogModel = z.strictObject({
  provider: text, id: text, name: text,
  contextSize: z.int().positive().nullable(),
  capabilities: z.array(text),
  inputPrice: price, outputPrice: price, cachedPrice: price,
  releasedAt: z.iso.datetime().nullable().optional(),
  rank: z.int().nonnegative().optional(),
  resolves: text.optional(),
})
export const providerHealth = z.strictObject({
  id: text, status: z.enum(['ready','needsLogin','needsUpdate','notInstalled','unreachable']),
  executable: text.nullable(), version: text.nullable(), latest: text.nullable(),
  loggedIn: z.boolean().nullable(), checkedAt: z.iso.datetime(),
})
const job = z.strictObject({ operation: z.uuid() })
const setup = z.strictObject({
  id: text, operation: z.uuid(), action: z.enum(['install','update','login']),
  phase: z.enum(['pending','running','checking','completed','denied','failed','cancelled']),
  notice: z.strictObject({ key: text, params: z.record(z.string(), z.string()) }),
})
const refresh = z.strictObject({ id: text, count: z.int().nonnegative(), refreshedAt: z.iso.datetime() })
export const setupMethods = {
  'providers.detect': { params: scope, result: z.array(providerHealth) },
  'providers.health': { params: scope, result: z.array(providerHealth) },
  'providers.install': { params: target, result: job },
  'providers.update': { params: target, result: job },
  'providers.login': { params: target, result: job },
  'providers.cancel': { params: job, result: z.literal(true) },
  'models.refresh': { params: scope, result: z.array(providerHealth) },
  'models.search': {
    params: z.strictObject({ provider: text.optional(), query: z.string().optional(),
      capability: text.optional(), limit: z.int().positive().max(500).optional(), offset: z.int().nonnegative().optional() }),
    result: z.strictObject({ total: z.int(), models: z.array(catalogModel) }),
  },
}
export const setupEvents = {
  'provider.health': providerHealth,
  'provider.setup': setup,
  'models.refreshed': refresh,
  'models.refreshFailed': target,
}
export type CatalogModel = z.infer<typeof catalogModel>
export type ProviderHealth = z.infer<typeof providerHealth>
export type SetupEvent = z.infer<typeof setup>
