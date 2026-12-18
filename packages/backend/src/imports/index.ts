import { homedir } from 'node:os'
import { join, basename, dirname } from 'node:path'
import { existsSync, readFileSync, mkdirSync, writeFileSync, realpathSync } from 'node:fs'
import { defineManifest } from '@endash/plugin-sdk'
import type { Params, Result } from '@endash/protocol'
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

const versions = { codex:1,claude:1,t3:2 }

export class Importers implements TrustedPlugin {
  readonly manifest = defineManifest({
    id:'endash.import',name:'import.title',version:'1.0.0',engine:'^1',backend:'index.js',permissions:[],
    contributions:Object.entries(versions).map(([id,version]) => ({
      kind:'importer',id,description:'import.'+id,formats:[id+'.v'+version],
    })),
  })

  constructor(private readonly graph: Graph,private readonly events: EventBus,private readonly registry: Extensions,
    private readonly memory: Memory,private readonly workspace: Workspaces,private readonly layout: Home,private readonly home = homedir()) {}

  activate(registry: Extensions) {
    const owner = this.manifest.id
    for (const declaration of this.manifest.contributions) {
      if (declaration.kind !== 'importer') continue
      registry.add('importer',{ owner,id:owner+'.'+declaration.id,declaration,invoke:async ({ format,content }) => {
        if (!declaration.formats.includes(format)) throw new Rejected('import.unsupported')
        return [{ path:format,content:scrub(content) }]
      } })
    }
  }

  private skill(source:string,path:string,content:string) {
    const name = basename(dirname(path))
    if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) return
    const root = join(this.layout.app,'skills')
    const folder = join(root,source+'-'+name)
    if (realpathSync(root) !== root || existsSync(folder)) return
    mkdirSync(folder,{ mode:0o700 })
    writeFileSync(join(folder,'SKILL.md'),content,{ flag:'wx',mode:0o600 })
  }

  async run({ source,agentId }: Params<'imports.preview'>,preview: boolean): Promise<Result<'imports.preview'>> {
    const version = versions[source]
    const adapter = this.registry.get('importer',this.manifest.id+'.'+source)
    if (!adapter) throw new Rejected('import.unavailable')
    const report = { source,version,counts:{} as Record<string,number>,imported:0,skipped:0 }
    const project = agentId ? this.graph.get(agentId).folder : undefined
    for (const { path,kind } of inventory(this.home,source,project)) {
      report.counts[kind] = (report.counts[kind] ?? 0)+1
      try {
        if (preview) {
          if (kind === 'database') report.counts.events = Number([...t3(path,true)][0])
          continue
        }
        for await (const content of read(path,kind)) {
          if (!content.trim()) continue
          const rows = await adapter.invoke({ format:source+'.v'+version,content })
          for (const row of rows) {
            if (kind === 'skill') this.skill(source,path,row.content)
            this.memory.write({ title:source+' '+basename(path),content:row.content,entities:[source,kind] })
            report.imported++
          }
        }
      } catch { report.skipped++ }
    }
    if (!preview) this.events.publish({ type:'import.completed',payload:report })
    return report
  }

  configurations({ agentId,source }: Params<'mcp.import'>) {
    return mcpConfigs(this.home,source,agentId,this.graph.get(agentId).folder)
  }

  async generate({ agentId,memories }: Params<'imports.generate'>) {
    const agent = this.graph.get(agentId)
    const body = memories.map(id => {
      const record = this.memory.recall(id)
      if (!record) throw new Rejected('memory.unknown')
      return '## '+record.title+'\n\n'+record.content
    }).join('\n\n')
    const files = ['CLAUDE.md','AGENTS.md']
    for (const file of files) {
      const path = join(agent.folder,file)
      if (existsSync(path) && !safe(path)) throw new Rejected('workspace.unsafePath')
      const existing = existsSync(path) ? readFileSync(path,'utf8') : ''
      const section = '# Endash One\n\n' + body + '\n\n[Endash One]: endash://memory\n'
      const preserved = existing.replace(/(?:^|\n)# Endash One\n[\s\S]*?\n\[Endash One\]: endash:\/\/memory\n/, '')
      await this.workspace.write(agent,path,preserved + (preserved ? '\n\n' : '') + section)
    }
    this.events.publish({ type:'instructions.generated',agentId,payload:{ agentId,files } })
    return files
  }
}
