import { Rejected } from '../ai/errors.js'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parse } from 'yaml'
import { z } from 'zod'
import { qualifiedId, themeSchema, themeVariables } from '@endash/plugin-sdk'
import type { SkillInfo } from '@endash/protocol'
import type { EventBus } from '../events.js'
import type { Home } from '../home.js'
import type { Logger } from '../logging.js'
import { readAsset } from '../plugins/files.js'
import type { Extensions, Skill } from './registry.js'

const frontmatter = z.object({
  name: z.string().max(64).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  description: z.string().trim().min(1).max(1024),
})

export function loadSkill(root: string, file: string, source: SkillInfo['source'], id?: string): Skill {
  const raw = readAsset(root, file).replaceAll('\r\n', '\n')
  const match = /^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(raw)
  if (!match) throw new Rejected('plugins.invalidSkill')
  const info = frontmatter.parse(parse(match[1]!, { maxAliasCount: 0 }))
  return { ...info, id: qualifiedId.parse(id ?? source + '.' + info.name), source, enabled: true, removable: false, content: raw.slice(match[0].length) }
}

export interface SkillRegistry {
  list(): SkillInfo[]
  get(id: string): Skill
}

export class Assets implements SkillRegistry {
  private themesSnapshot = ''
  private skillsSnapshot = ''
  private readonly folders = new Map<string, string>()

  constructor(private readonly home: Home, private readonly extensions: Extensions,
    private readonly events: EventBus, private readonly log: Logger) {}

  refresh() {
    this.extensions.remove('files')
    const themes = join(this.home.app, 'themes')
    for (const item of readdirSync(themes, { withFileTypes: true })) {
      if (item.isSymbolicLink()) continue
      const file = item.isDirectory() ? join(item.name, 'theme.json') : item.name
      if (!file.endsWith('.json')) continue
      try {
        const theme = themeSchema.parse(JSON.parse(readAsset(themes, file)))
        const id = qualifiedId.parse('endash.' + theme.id)
        this.extensions.add('theme', { owner: 'files', id, theme: { ...theme, id },
          declaration: { kind: 'theme', id, file } })
      } catch {
        this.log.error('Invalid theme file')
      }
    }
    this.folders.clear()
    const disabled = this.disabled()
    const paths = {
      endash: join(this.home.app, 'skills'),
      claude: join(homedir(), '.claude', 'skills'),
      codex: join(homedir(), '.codex', 'skills'),
    }
    for (const source of ['endash', 'claude', 'codex'] as const) {
      const root = paths[source]
      if (!existsSync(root)) continue
      const folders = readdirSync(root)
      if (source === 'codex' && existsSync(join(root, '.system'))) {
        for (const dir of readdirSync(join(root, '.system'))) folders.push(join('.system', dir))
      }
      for (const folder of folders) {
        const file = join(folder, 'SKILL.md')
        if (!existsSync(join(root, file))) continue
        try {
          const loaded = source === 'endash' ? loadSkill(root, file, source)
            : loadSkill(realpathSync(join(root, folder)), 'SKILL.md', source)
          const removable = !folder.startsWith('.system')
          const skill = { ...loaded, enabled: !disabled.has(loaded.id), removable }
          this.extensions.add('skill', { owner: 'files', id: skill.id, skill,
            declaration: { kind: 'skill', id: skill.id, folder } })
          if (removable) this.folders.set(skill.id, join(root, folder))
        } catch {
          this.log.error('Invalid skill file')
        }
      }
    }
    this.changed()
  }

  changed() {
    const themes = this.themes()
    const skills = this.extensions.list('skill').map(entry => entry.skill)
    if (this.themesSnapshot !== JSON.stringify(themes)) {
      this.themesSnapshot = JSON.stringify(themes)
      this.events.publish({ type: 'themes.changed', payload: { ids: themes.map(t => t.id) } })
    }
    if (this.skillsSnapshot !== JSON.stringify(skills)) {
      this.skillsSnapshot = JSON.stringify(skills)
      this.events.publish({ type: 'skills.changed', payload: { ids: skills.map(s => s.id) } })
    }
  }

  private get disabledFile() {
    return join(this.home.state, 'skills-disabled.json')
  }

  private disabled() {
    try {
      return new Set(z.array(z.string()).parse(JSON.parse(readFileSync(this.disabledFile, 'utf8'))))
    } catch {
      return new Set<string>()
    }
  }

  enable(id: string, enabled: boolean) {
    this.get(id)
    const disabled = this.disabled()
    if (enabled) disabled.delete(id)
    else disabled.add(id)
    writeFileSync(this.disabledFile, JSON.stringify([...disabled]), { mode: 0o600 })
    this.refresh()
  }

  remove(id: string) {
    this.get(id)
    const folder = this.folders.get(id)
    if (!folder) throw new Rejected('plugins.skillLocked')
    const trash = join(this.home.state, 'trash', 'skills')
    mkdirSync(trash, { recursive: true })
    const target = join(trash, id + '-' + Date.now())
    try {
      renameSync(folder, target)
    } catch {
      cpSync(folder, target, { recursive: true, verbatimSymlinks: true })
      rmSync(folder, { recursive: true, force: true })
    }
    const disabled = this.disabled()
    if (disabled.delete(id)) writeFileSync(this.disabledFile, JSON.stringify([...disabled]), { mode: 0o600 })
    this.refresh()
  }

  themes() {
    return this.extensions.list('theme').map(({ theme }) => ({ ...theme, css: themeVariables(theme) }))
  }

  list() {
    return this.extensions.list('skill').map(({ skill: { content, ...info } }) => info)
  }

  get(id: string) {
    const entry = this.extensions.get('skill', id)
    if (!entry) throw new Rejected('plugins.unknownSkill')
    return entry.skill
  }
}
