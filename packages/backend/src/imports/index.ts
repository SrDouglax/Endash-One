import { ImportJobs } from './jobs.js'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { existsSync, readFileSync } from 'node:fs'
import { defineManifest } from '@endash/plugin-sdk'
import type { Params } from '@endash/protocol'
import type { Home } from '../home.js'
import type { Graph } from '../ai/graph.js'
import type { EventBus } from '../events.js'
import type { Extensions } from '../extensions/registry.js'
import type { TrustedPlugin } from '../plugins/trusted.js'
import type { MemoryEngine } from '../memory/engine.js'
import type { Workspaces } from '../workspace/index.js'
import { Rejected } from '../ai/errors.js'
import { safe } from './files.js'
import { adapter, versions } from './channel.js'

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

  readonly jobs: ImportJobs

  constructor(
    private readonly graph: Graph,
    private readonly events: EventBus,
    private readonly registry: Extensions,
    private readonly memory: MemoryEngine,
    private readonly workspace: Workspaces,
    private readonly layout: Home,
    private readonly home = homedir(),
  ) {
    this.jobs = new ImportJobs(events, memory.archive)
  }

  activate(registry: Extensions) {
    const owner = this.manifest.id
    for (const declaration of this.manifest.contributions) {
      if (declaration.kind !== 'importer') continue
      registry.add('importer', {
        owner,
        id: owner + '.' + declaration.id,
        declaration,
        invoke: adapter(declaration.formats),
      })
    }
  }

  private request(input: Params<'imports.preview'> | Params<'imports.run'>) {
    const project = input.agentId ? this.graph.get(input.agentId).folder : undefined
    return { home: this.home, layout: this.layout, project, input }
  }

  preview(input: Params<'imports.preview'>) {
    return this.jobs.preview({ ...this.request(input), action: 'preview' })
  }

  run(input: Params<'imports.run'>) {
    const adapter = this.registry.get('importer', this.manifest.id + '.' + input.source)
    if (!adapter || adapter.owner !== this.manifest.id) throw new Rejected('import.unavailable')
    return this.jobs.run({ ...this.request(input), action: 'run', formats: adapter.declaration.formats })
  }

  configurations({ agentId, source }: Params<'mcp.import'>) {
    return this.jobs.configurations({ ...this.request({ source, agentId }), action: 'mcp' })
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
