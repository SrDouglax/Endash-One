import { z } from 'zod'
import { qualifiedId as id, manifestSchema, themeSchema } from '@endash/plugin-sdk'

const empty = z.strictObject({})
const target = z.strictObject({ id })
const enabled = z.boolean()
const text = z.string()
const revision = z.string().regex(/^[a-f\d]{40,64}$/)
const change = z.strictObject({ revision, description: text, timestamp: text })
const plugin = z.strictObject({
  manifest: manifestSchema,
  builtin: z.boolean(),
  execution: z.enum(['trusted', 'sandbox']).optional(),
  enabled,
  status: z.enum(['disabled', 'blocked', 'starting', 'running', 'failed', 'restarting']),
  pid: z.int().optional(),
  reason: text.optional(),
})
const skill = z.strictObject({
  id, name: text, description: text,
  source: z.enum(['endash', 'claude', 'codex', 'plugin']),
  enabled: z.boolean(),
  removable: z.boolean(),
})
const feature = z.strictObject({ id, enabled })
const selection = z.strictObject({ id: id.nullable() })
const refresh = { params: empty, result: z.literal(true) }
const toggle = { params: target, result: plugin }
export const extensionMethods = {
  'plugins.list': { params: empty, result: z.array(plugin) },
  'plugins.install': { params: z.strictObject({ path: text.min(1) }), result: plugin },
  'plugins.disable': toggle,
  'plugins.enable': toggle,
  'plugins.reload': toggle,
  'plugins.uninstall': { params: target, result: z.literal(true) },
  'plugins.refresh': refresh,
  'extensions.call': {
    params: z.strictObject({ id, input: z.record(z.string(), z.json()) }), result: z.json(),
  },
  'features.list': { params: empty, result: z.array(feature) },
  'features.set': { params: feature, result: feature },
  'themes.list': { params: empty, result: z.strictObject({
    selected: id.nullable(), themes: z.array(themeSchema.extend({ css: text })),
  }) },
  'themes.select': { params: selection, result: selection },
  'themes.refresh': refresh,
  'skills.list': { params: empty, result: z.array(skill) },
  'skills.get': { params: target, result: skill.extend({ content: text }) },
  'skills.refresh': refresh,
  'skills.set': { params: z.strictObject({ id, enabled }), result: z.literal(true) },
  'skills.remove': { params: target, result: z.literal(true) },
  'history.list': { params: empty, result: z.array(change) },
  'history.commit': { params: z.strictObject({ description: text.trim().min(1).max(200) }), result: change },
  'history.rollback': { params: z.strictObject({ revision }), result: change },
}

export const extensionEvents = {
  'plugin.lifecycle': z.strictObject({
    id,
    action: z.enum(['discovered','installed','enabled','disabled','uninstalled','starting','started',
      'stopped','blocked','failed','reloaded','crashed','restarting','removed']),
    pid: z.int().optional(),
    delay: z.number().optional(),
  }),
  'feature.changed': feature,
  'theme.selected': selection,
  'themes.changed': z.strictObject({ ids: z.array(id) }),
  'skills.changed': z.strictObject({ ids: z.array(id) }),
  'history.committed': change,
  'history.rolled-back': change.extend({ target: revision }),
  'extension.event': z.strictObject({ id, payload: z.record(z.string(), z.json()) }),
}
export type PluginInfo = z.infer<typeof plugin>
export type SkillInfo = z.infer<typeof skill>
export type Change = z.infer<typeof change>
export type Lifecycle = z.infer<typeof extensionEvents['plugin.lifecycle']>
