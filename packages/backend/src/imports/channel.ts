import { scrub } from '../privacy.js'
import { Rejected } from '../ai/errors.js'
import type { Input, Output } from '@endash/plugin-sdk'
import type { ImportProgress, Params, Result } from '@endash/protocol'
import type { Home } from '../home.js'
import type { Change } from '../memory/source.js'

export type Stamps = [string, string | null][]
export function signature(stat: import('node:fs').BigIntStats | undefined) {
  return stat ? [stat.dev, stat.ino, stat.ctimeNs, stat.size].join('/') : null
}

export const versions = { codex: 1, claude: 1, t3: 2 }
export function adapter(formats: readonly string[]) {
  return async ({ format, content }: Input<'importer'>): Promise<Output<'importer'>> => {
    if (!formats.includes(format)) throw new Rejected('import.unsupported')
    return [{ path: format, content: scrub(content) }]
  }
}
export type Preview = Result<'imports.preview'>
export type Report = Result<'imports.run'>
export type Request = {
  home: string
  layout: Home
  project?: string
  input: Params<'imports.run'> & Params<'imports.preview'>
  action: ImportProgress['action']
  formats?: string[]
  fingerprint?: string
}
export type Update =
  | { type: 'batch'; changes: Change[]; processed: number; imported: number; skipped: number }
  | { type: 'preview'; total: number; fingerprint: string; stamps?: Stamps; result?: Preview }
  | { type: 'mcp'; result: Result<'mcp.import'> }
  | { type: 'done'; report: Report }
  | { type: 'error'; key: string }
