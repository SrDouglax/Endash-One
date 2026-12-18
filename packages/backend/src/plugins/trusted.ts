import type { Manifest } from '@endash/plugin-sdk'
import type { Extensions } from '../extensions/registry.js'

export interface TrustedPlugin {
  readonly manifest: Manifest
  activate(registry: Extensions): void
}
