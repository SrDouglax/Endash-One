import type { Agent } from '@endash/protocol'

export const modes = ['ask', 'read', 'folder', 'full'] as const

export class ProviderGuarantees {
  static modes(provider: string): Agent['mode'][] {
    switch (provider) {
      case 'endash.providers.openai':
      case 'endash.providers.anthropic':
      case 'endash.providers.google':
      case 'endash.providers.openrouter':
      case 'endash.providers.compatible':
      case 'endash.providers.claude':
        return [...modes]
      case 'endash.providers.codex':
        return ['read', 'folder', 'full']
      case 'endash.providers.opencode':
      case 'endash.providers.antigravity':
      case 'endash.providers.acp':
        return ['full']
      default:
        return []
    }
  }

  static permits(child: Agent, parent: Agent) {
    const supported = this.modes(child.provider)
    return (
      supported.includes(child.mode) &&
      supported.includes(parent.mode) &&
      modes.indexOf(child.mode) <= modes.indexOf(parent.mode)
    )
  }
}
