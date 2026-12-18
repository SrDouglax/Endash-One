import type { Entry } from '../extensions/registry.js'

export function attachmentTypes(provider: Entry<'provider'> | undefined): string[] {
  if (provider?.owner !== 'endash.providers') return []
  const types = ['text/plain', 'image/png', 'image/jpeg', 'image/webp', 'image/gif']
  if (['openai', 'google', 'anthropic', 'openrouter', 'compatible', 'claude'].includes(provider.declaration.id))
    types.push('application/pdf')
  return types
}
