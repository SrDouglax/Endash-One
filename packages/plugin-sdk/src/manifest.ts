import { z } from 'zod'
import { valid, validRange } from 'semver'
import { identifier } from './theme.js'

export const engineVersion = '1.0.0'
const path = z.string().max(240).regex(/^(?:[\w-]+\/)*[\w-][\w.-]*$/)
const label = z.string().trim().min(1).max(256)
const base = { id: identifier, feature: identifier.optional() }
const fields = z.record(z.string().max(80).regex(/^[a-z][a-zA-Z0-9.-]*$/), z.enum(['string', 'number', 'boolean', 'json']))
const callable = { ...base, description: z.string().trim().min(1).max(4096) }
export const contributionSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('provider'), ...callable, models: z.array(label) }),
  z.strictObject({ kind: z.literal('tool'), ...callable, input: fields }),
  z.strictObject({ kind: z.literal('method'), ...base, params: fields }),
  z.strictObject({ kind: z.literal('event'), ...base, payload: fields }),
  z.strictObject({ kind: z.literal('retriever'), ...callable }),
  z.strictObject({ kind: z.literal('importer'), ...callable, formats: z.array(label) }),
  z.strictObject({ kind: z.literal('mcp'), ...callable, tools: z.array(identifier) }),
  z.strictObject({ kind: z.literal('command'), ...base, title: label }),
  z.strictObject({ kind: z.literal('setting'), ...base, title: label, default: z.json() }),
  z.strictObject({ kind: z.literal('interface'), ...base, slot: identifier, component: label }),
  z.strictObject({ kind: z.literal('theme'), ...base, file: path }),
  z.strictObject({ kind: z.literal('skill'), ...base, folder: path }),
])

export const permissionSchema = z.enum(['events.emit', 'storage', 'log', 'provider'])
const range = z.string().min(1).max(128).refine(value => !!validRange(value))
export const manifestSchema = z.strictObject({
  id: identifier,
  name: label,
  version: z.string().refine(value => !!valid(value)),
  engine: range,
  dependencies: z.record(identifier, range).default({}),
  permissions: z.array(permissionSchema),
  contributions: z.array(contributionSchema).max(256),
  backend: path.optional(),
  interface: path.optional(),
  migrations: z.array(z.strictObject({ version: z.int().positive(), from: identifier, to: identifier })).default([]),
}).superRefine((m, ctx) => {
  const issue = (message: string) => ctx.addIssue({ code: 'custom', message })
  const seen = new Set<string>()
  for (const c of m.contributions) {
    if (seen.has(c.id)) issue('Duplicate contribution id')
    seen.add(c.id)
    if (c.kind === 'provider' && !m.permissions.includes('provider')) issue('plugins.providerPermission')
    if (c.kind === 'interface' && !m.interface) issue('Missing interface entry')
    if (['provider','tool','method','retriever','importer','mcp','command'].includes(c.kind) && !m.backend) {
      issue('Missing backend entry')
    }
  }
  if (m.migrations.some((step, index) => step.version !== index + 1 || step.from === step.to)
    || (m.migrations.length && !m.permissions.includes('storage'))) issue('Invalid storage migrations')
})

export type Manifest = z.output<typeof manifestSchema>
export type Contribution = z.output<typeof contributionSchema>
export type Kind = Contribution['kind']
export type Declaration<K extends Kind> = Extract<Contribution, { kind: K }>
export type Permission = z.infer<typeof permissionSchema>
export const defineManifest = (manifest: z.input<typeof manifestSchema>): Manifest => manifestSchema.parse(manifest)
export const defineContribution = <T extends Contribution>(value: T): T => value
