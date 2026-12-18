import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { basename, join } from 'node:path'
import { credentialFile, scrub } from '../privacy.js'
import type { ImportItem, ImportSource, Result } from '@endash/protocol'
import { parse } from 'smol-toml'
import { z } from 'zod'

export type Candidate = { path: string; kind: ImportItem['kind'] }
export function safe(path: string) {
  if (credentialFile(basename(path)) || !existsSync(path) || realpathSync(path) !== path) return false
  const info = lstatSync(path)
  return info.isFile() && info.nlink === 1
}

function folders(root: string) {
  if (!existsSync(root) || realpathSync(root) !== root || !lstatSync(root).isDirectory()) return []
  return readdirSync(root, { withFileTypes: true }).filter(
    (item) => !item.isSymbolicLink() && !credentialFile(item.name),
  )
}

export function* inventory(
  home: string,
  source: ImportSource,
  project?: string,
  watch: (path: string) => void = () => {},
): Generator<Candidate> {
  const root = join(home, '.' + source)
  function* one(path: string, kind: ImportItem['kind']) {
    watch(path)
    if (safe(path)) yield { path, kind }
  }
  function* tree(dir: string, kind: ImportItem['kind'], filter: RegExp): Generator<Candidate> {
    watch(dir)
    for (const entry of folders(dir)) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) yield* tree(path, kind, filter)
      else if (filter.test(entry.name)) yield* one(path, kind)
    }
  }
  if (source === 't3') {
    const data = join(root, 'userdata')
    watch(data)
    for (const entry of folders(data)) {
      const match = /^(settings|keybindings|themes?)\.(json|jsonc)$/i.exec(entry.name)
      if (match) {
        const name = match[1]!.toLowerCase()
        yield* one(join(data, entry.name), name === 'settings' || name === 'keybindings' ? name : 'theme')
      }
    }
    yield* tree(join(data, 'themes'), 'theme', /\.(json|css)$/)
    yield* one(join(data, 'statev2.sqlite'), 'database')
    return
  }
  const instructions = source === 'claude' ? 'CLAUDE.md' : 'AGENTS.md'
  yield* one(join(root, instructions), 'instructions')
  if (project && project !== root) yield* one(join(project, instructions), 'instructions')
  yield* tree(join(root, 'skills'), 'skill', /^SKILL\.md$/)
  if (source === 'claude') {
    yield* tree(join(root, 'memory'), 'memory', /\.md$/i)
    watch(join(root, 'projects'))
    for (const dir of folders(join(root, 'projects'))) {
      yield* tree(join(root, 'projects', dir.name, 'memory'), 'memory', /\.md$/i)
    }
  } else {
    yield* one(join(root, 'config.toml'), 'configuration')
    yield* tree(join(root, 'memories'), 'memory', /\.(md|jsonl)$/)
    yield* tree(join(root, 'sessions'), 'session', /\.jsonl$/)
  }
}

const config = z.record(z.string(), z.unknown())
export function mcpConfigs(
  home: string,
  source: 'claude' | 'codex',
  agentId: string,
  folder: string,
): Result<'mcp.import'> {
  const paths =
    source === 'codex'
      ? [join(home, '.codex/config.toml')]
      : [join(home, '.claude.json'), join(home, '.claude/settings.json'), join(folder, '.mcp.json')]
  const result: Result<'mcp.import'> = []
  for (const file of paths) {
    if (!safe(file)) continue
    const raw = readFileSync(file, 'utf8')
    const data = config.parse(source === 'codex' ? parse(raw) : JSON.parse(raw))
    const servers = config.parse(data.mcp_servers ?? data.mcpServers ?? {})
    for (const [name, value] of Object.entries(servers)) {
      if (!/^[a-z][a-z0-9-]{0,39}$/.test(name)) continue
      const item = config.parse(value)
      if (item.url && typeof item.url === 'string') {
        const url = new URL(item.url)
        if (!url.search && !url.username && !url.password && !url.hash && scrub(url.href) === url.href) {
          result.push({ agentId, name, server: { transport: 'http', url: url.href } })
        }
      } else if (typeof item.command === 'string') {
        const args = z.array(z.string()).parse(item.args ?? [])
        const invocation = [item.command, ...args].join(' ')
        if (!/token|secret|password|api.key|authorization/i.test(invocation) && scrub(invocation) === invocation) {
          result.push({ agentId, name, server: { transport: 'stdio', command: item.command, args } })
        }
      }
    }
  }
  return result
}
