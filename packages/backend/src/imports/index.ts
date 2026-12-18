import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import { join, basename, dirname, relative } from 'node:path'
import { lstatSync, existsSync, readFileSync, mkdirSync, writeFileSync, realpathSync } from 'node:fs'
import { defineManifest } from '@endash/plugin-sdk'
import type { ImportItem, Params, Result } from '@endash/protocol'
import type { Home } from '../home.js'
import type { Graph } from '../ai/graph.js'
import type { EventBus } from '../events.js'
import type { Extensions } from '../extensions/registry.js'
import type { TrustedPlugin } from '../plugins/trusted.js'
import type { Memory } from '../memory/engine.js'
import type { Workspaces } from '../workspace/index.js'
import { scrub } from '../privacy.js'
import { Rejected } from '../ai/errors.js'
import { inventory, mcpConfigs, safe } from './files.js'
import { read, t3 } from './read.js'

const versions = { codex: 1, claude: 1, t3: 2 }

export class Importers implements TrustedPlugin {
  readonly manifest = defineManifest({
    id: 'endash.import',
    name: 'import.title',
    version: '1.0.0',
    engine: '^1',
    backend: 'index.js',
    permissions: [],
    contributions: Object.entries(versions).map(([id, version]) => ({
      kind: 'importer',
      id,
      description: 'import.' + id,
      formats: [id + '.v' + version],
    })),
  })

  constructor(
    private readonly graph: Graph,
    private readonly events: EventBus,
    private readonly registry: Extensions,
    private readonly memory: Memory,
    private readonly workspace: Workspaces,
    private readonly layout: Home,
    private readonly home = homedir(),
  ) {}

  activate(registry: Extensions) {
    const owner = this.manifest.id
    for (const declaration of this.manifest.contributions) {
      if (declaration.kind !== 'importer') continue
      registry.add('importer', {
        owner,
        id: owner + '.' + declaration.id,
        declaration,
        invoke: async ({ format, content }) => {
          if (!declaration.formats.includes(format)) throw new Rejected('import.unsupported')
          return [{ path: format, content: scrub(content) }]
        },
      })
    }
  }

  private skill(source: string, path: string, content: string) {
    const name = basename(dirname(path))
    if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) return
    const root = join(this.layout.app, 'skills')
    const folder = join(root, source + '-' + name)
    if (realpathSync(root) !== root || existsSync(folder)) return
    mkdirSync(folder, { mode: 0o700 })
    writeFileSync(join(folder, 'SKILL.md'), content, { flag: 'wx', mode: 0o600 })
  }

  private items({ source, agentId }: Params<'imports.preview'>) {
    const project = agentId ? this.graph.get(agentId).folder : undefined
    const root = join(this.home, '.' + source)
    return Array.from(inventory(this.home, source, project), ({ path, kind }) => {
      const scope =
        kind === 'instructions' && project && dirname(path) === project && project !== root ? 'project' : 'home'
      const name = scrub(relative(scope === 'project' ? project! : root, path))
      const stat = lstatSync(path, { bigint: true })
      const id = createHash('sha256')
        .update(
          JSON.stringify([
            source,
            agentId,
            path,
            kind,
            String(stat.dev),
            String(stat.ino),
            String(stat.ctimeNs),
            String(stat.size),
          ]),
        )
        .digest('hex')
      const item: ImportItem = { id, name, scope, kind }
      return { path, item }
    })
  }

  private report(source: Params<'imports.preview'>['source']): Result<'imports.run'> {
    return { source, version: versions[source], counts: {}, imported: 0, skipped: 0 }
  }

  preview(input: Params<'imports.preview'>): Result<'imports.preview'> {
    const report = this.report(input.source)
    const items = this.items(input).map(({ path, item }) => {
      report.counts[item.kind] = (report.counts[item.kind] ?? 0) + 1
      if (item.kind === 'database') {
        try {
          report.counts.events = Number([...t3(path, true)][0])
        } catch {
          report.skipped++
        }
      }
      return item
    })
    return { ...report, items }
  }

  async run(input: Params<'imports.run'>): Promise<Result<'imports.run'>> {
    const { source, itemIds, kinds } = input
    const report = this.report(source)
    const adapter = this.registry.get('importer', this.manifest.id + '.' + source)
    if (!adapter) throw new Rejected('import.unavailable')
    const candidates = this.items(input)
    const known = new Set(candidates.map(({ item }) => item.id))
    if (itemIds?.some((id) => !known.has(id))) throw new Rejected('import.staleSelection')
    const selected = new Set(itemIds)
    for (const {
      path,
      item: { kind, id },
    } of candidates) {
      if ((itemIds || kinds) && !selected.has(id) && !kinds?.includes(kind)) continue
      report.counts[kind] = (report.counts[kind] ?? 0) + 1
      try {
        for await (const content of read(path, kind)) {
          if (!content.trim()) continue
          const rows = await adapter.invoke({ format: source + '.v' + report.version, content })
          for (const row of rows) {
            if (kind === 'skill') this.skill(source, path, row.content)
            this.memory.write({ title: source + ' ' + basename(path), content: row.content, entities: [source, kind] })
            report.imported++
          }
        }
      } catch {
        report.skipped++
      }
    }
    this.events.publish({ type: 'import.completed', payload: report })
    return report
  }

  configurations({ agentId, source }: Params<'mcp.import'>) {
    return mcpConfigs(this.home, source, agentId, this.graph.get(agentId).folder)
  }

  async generate({ agentId, memories }: Params<'imports.generate'>) {
    const agent = this.graph.get(agentId)
    const body = memories
      .map((id) => {
        const record = this.memory.recall(id)
        if (!record) throw new Rejected('memory.unknown')
        return '## ' + record.title + '\n\n' + record.content
      })
      .join('\n\n')
    const files = ['CLAUDE.md', 'AGENTS.md']
    for (const file of files) {
      const path = join(agent.folder, file)
      if (existsSync(path) && !safe(path)) throw new Rejected('workspace.unsafePath')
      const existing = existsSync(path) ? readFileSync(path, 'utf8') : ''
      const section = '# Endash One\n\n' + body + '\n\n[Endash One]: endash://memory\n'
      const preserved = existing.replace(/(?:^|\n)# Endash One\n[\s\S]*?\n\[Endash One\]: endash:\/\/memory\n/, '')
      await this.workspace.write(agent, path, preserved + (preserved ? '\n\n' : '') + section)
    }
    this.events.publish({ type: 'instructions.generated', agentId, payload: { agentId, files } })
    return files
  }
}
