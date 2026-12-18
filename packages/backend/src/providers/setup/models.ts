import type { CatalogModel } from '@endash/protocol'
import { z } from 'zod'

const maybe = z.number().nonnegative().nullish()
export const remote = z.object({
  id: z.string().optional(), name: z.string().optional(), displayName: z.string().optional(),
  display_name: z.string().optional(), inputTokenLimit: maybe, context_length: maybe, context_window: maybe,
  supportedGenerationMethods: z.array(z.string()).optional(), supported_parameters: z.array(z.string()).optional(),
  architecture: z.object({ input_modalities: z.array(z.string()).optional() }).nullish(),
  pricing: z.object({ prompt: z.coerce.number().optional(), completion: z.coerce.number().optional(),
    input_cache_read: z.coerce.number().optional() }).nullish(),
  limit: z.object({ context: maybe }).optional(),
  cost: z.object({ input: maybe, output: maybe, cache: z.object({ read: maybe }).optional() }).optional(),
  capabilities: z.record(z.string(), z.unknown()).nullish(),
  created: z.number().positive().nullish(),
  created_at: z.string().nullish(),
  release_date: z.string().nullish(),
})

export function model(provider: string, id: string, name = id, capabilities: string[] = []): CatalogModel {
  return { provider, id, name, capabilities, inputPrice: null, outputPrice: null, cachedPrice: null, contextSize: null }
}

function released(seconds?: number | null, stamp?: string | null) {
  const time = seconds ? seconds * 1000 : stamp ? Date.parse(stamp) : NaN
  return Number.isFinite(time) && time > 0 ? new Date(time).toISOString() : null
}

function perMillion(price?: number) {
  return price != null && price >= 0 ? Number((price * 1e6).toPrecision(12)) : null
}

export function normalize(provider: string, raw: unknown, qualified?: string) {
  const parsed = remote.safeParse(raw)
  if (!parsed.success) return
  const m = parsed.data
  const id = qualified ?? m.id ?? m.name?.replace(/^models\//,'')
  if (!id) return
  const caps = new Set([...(m.supported_parameters ?? []), ...(m.supportedGenerationMethods ?? []),
    ...(m.architecture?.input_modalities ?? [])])
  for (const [name, enabled] of Object.entries(m.capabilities ?? {})) {
    if (enabled === true || (enabled && typeof enabled === 'object' && 'supported' in enabled && enabled.supported)) {
      caps.add(name === 'toolcall' ? 'tools' : name)
    }
  }
  const result = model(provider, id, m.displayName || m.display_name || m.name || id, [...caps])
  result.contextSize = m.inputTokenLimit || m.context_length || m.context_window || m.limit?.context || null
  result.inputPrice = m.cost?.input ?? perMillion(m.pricing?.prompt)
  result.outputPrice = m.cost?.output ?? perMillion(m.pricing?.completion)
  result.cachedPrice = m.cost?.cache?.read ?? perMillion(m.pricing?.input_cache_read)
  result.releasedAt = released(m.created, m.created_at ?? m.release_date)
  return result
}

export class ClaudeAlias {
  private static readonly PATTERN = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/

  static row(provider: string, info: { value: string; displayName: string; resolvedModel?: string; supportsEffort?: boolean }): CatalogModel {
    const capabilities = info.supportsEffort ? ['reasoning'] : []
    if (info.value === 'default') capabilities.push('recommended')
    const result = model(provider, info.value, ClaudeAlias.name(info.resolvedModel) ?? info.displayName, capabilities)
    if (info.resolvedModel) result.resolves = info.resolvedModel
    return result
  }

  static name(resolved?: string): string | null {
    const match = resolved?.match(ClaudeAlias.PATTERN)
    if (!match) return null
    const [, family = '', major, minor] = match
    return `${family.charAt(0).toUpperCase()}${family.slice(1)} ${major}${minor ? `.${minor}` : ''}`
  }

  static routerId(resolved: string): string {
    const match = resolved.match(ClaudeAlias.PATTERN)
    if (!match) return resolved
    const [, family, major, minor] = match
    return `claude-${family}-${major}${minor ? `.${minor}` : ''}`
  }
}
