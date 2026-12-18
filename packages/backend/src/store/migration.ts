import { retiredProvider, unconfigured } from '../providers/retired.js'
import { isDeepStrictEqual } from 'node:util'
import type { EventDraft, UsageLimits } from '@endash/protocol'
import { plans, budgetDefaults } from '../core/usage.js'

type Stored = EventDraft & { version?: number }

export function eventVersion(type: EventDraft['type']) {
  return type === 'usage.limits' || type === 'task.started' ? 2 : 1
}

export function migrate(raw: Record<string, unknown>): Stored | undefined {
  const { type, agentId } = raw
  const p = raw.payload as Record<string, unknown>
  if ((type === 'agent.created' || type === 'agent.updated') && p.provider === retiredProvider) {
    return { ...raw, payload: { ...p, provider: unconfigured, model: unconfigured, needsModel: true } } as Stored
  }
  if (type === 'memory.embedding' && (p.embedding as { provider?: string } | null)?.provider === retiredProvider)
    return { ...raw, payload: { ...p, embedding: null } } as Stored
  if (type === 'preferences.changed' && Array.isArray(p.favoriteModels)) {
    p.favoriteModels = p.favoriteModels.filter((id) => !String(id).startsWith(retiredProvider + '::'))
  }
  if (type === 'usage.limits') {
    const limits = raw.payload as UsageLimits
    limits.plans = limits.plans.filter((entry) => entry.provider !== retiredProvider)
    for (const id of Object.keys(limits.prices)) if (id.startsWith(retiredProvider + '/')) delete limits.prices[id]
  }
  if (type === 'usage.limits' && Number(raw.version ?? 0) < 2) {
    const { presets } = raw.payload as UsageLimits
    if (isDeepStrictEqual(presets?.percent, { small: 1, medium: 5, large: 10 })) {
      return { ...raw, payload: { ...p, presets: { ...presets, percent: budgetDefaults().presets.percent } } } as Stored
    }
  }
  if (type === 'task.started' && 'granted' in p) {
    return {
      ...raw,
      payload: {
        agentId: p.agentId,
        taskId: p.taskId,
        parentTask: p.parentTask,
        provider: null,
        unit: null,
        budget: null,
      },
    } as Stored
  }
  if (type === 'agent.notice' && String((p.notice as { key: string }).key).startsWith('credits.')) return
  if (typeof type !== 'string' || !type.startsWith('credits.')) return raw as Stored
  if (type === 'credits.returned')
    return {
      type: 'usage.closed',
      agentId,
      payload: { agentId: p.agentId, taskId: p.taskId, returned: null },
    } as Stored
  if (type === 'credits.settings') {
    return { type: 'usage.limits', payload: { ...budgetDefaults(), prices: p.prices } } as Stored
  }
  if (type !== 'credits.charged' && type !== 'credits.embedding') return
  const usage = (p.usage ?? {}) as Record<string, unknown>
  const api = !plans.has(String(p.provider))
  const estimated = api && p.source === 'tokens'
  const usd = estimated ? Number(p.credits) / 100 : api && p.source === 'reported' ? usage.usd : null
  return {
    type: 'usage.recorded',
    agentId,
    payload: {
      taskId: p.taskId ?? null,
      agentId: p.agentId ?? null,
      provider: p.provider,
      model: p.model,
      input: usage.input,
      output: usage.output,
      cached: usage.cached,
      usd,
      estimated,
      measured: usd != null,
      milliseconds: usage.milliseconds ?? 0,
    },
  } as Stored
}
