import { z } from 'zod'
import type { CatalogModel } from '@endash/protocol'
import { normalize } from './models.js'

const page = z.object({
  models: z.array(z.unknown()).optional(), data: z.array(z.unknown()).optional(),
  nextPageToken: z.string().optional(), has_more: z.boolean().optional(), last_id: z.string().nullish(),
})

export class ModelAPI {
  async list(provider: string, key: string | undefined, base?: string) {
    const headers: Record<string,string> = {}
    let endpoint: string
    switch (provider) {
      case 'endash.providers.openrouter':
        endpoint = 'https://openrouter.ai/api/v1/models'
        break
      case 'endash.providers.anthropic':
        endpoint = 'https://api.anthropic.com/v1/models?limit=1000'
        headers['anthropic-version'] = '2023-06-01'
        headers['x-api-key'] = key!
        break
      case 'endash.providers.google':
        endpoint = 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000'
        headers['x-goog-api-key'] = key!
        break
      default:
        endpoint = (base ?? 'https://api.openai.com/v1').replace(/\/$/,'') + '/models'
        headers.Authorization = 'Bearer ' + key
    }
    const url = new URL(endpoint)
    const models: CatalogModel[] = []
    const seen = new Set<string>()
    while (!seen.has(url.href)) {
      seen.add(url.href)
      const response = await fetch(url, { headers, signal: AbortSignal.timeout(15000), redirect: 'error' })
      if (response.status === 401 || response.status === 403) throw new Error('providers.needsLogin')
      if (!response.ok) throw new Error('providers.unreachable')
      const data = page.parse(await response.json())
      for (const item of data.models ?? data.data ?? []) {
        const entry = normalize(provider, item)
        if (entry) models.push(entry)
      }
      if (data.nextPageToken) url.searchParams.set('pageToken', data.nextPageToken)
      else if (data.has_more && data.last_id) url.searchParams.set('after_id',data.last_id)
      else break
    }
    if (!models.length) throw new Error('models.empty')
    return models
  }
}
