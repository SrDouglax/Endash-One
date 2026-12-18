import { z } from 'zod'

const obj = z.strictObject
const id = z.string().min(1).max(180)
const text = z.string().min(1)
const amount = z.number().positive()
const count = z.int().nonnegative()
const empty = obj({})
const target = obj({ agentId: id })
const ok = z.literal(true)
const mode = z.enum(['ask', 'read', 'folder', 'full'])
const preset = z.enum(['small', 'medium', 'large'])
const status = z.enum([
  'idle',
  'thinking',
  'usingTool',
  'waiting',
  'delegating',
  'finishing',
  'done',
  'error',
  'overBudget',
])
const action = z.enum(['read', 'write', 'execute', 'network'])
const decision = z.enum(['allow', 'ask', 'deny'])
const notice = obj({ key: text, params: z.record(z.string(), z.union([z.string(), z.number()])) })
const selection = { provider: id, model: id }
const revision = count.optional()
const profile = obj({ name: z.string().trim().min(1).max(120), preset })
const fileName = z
  .string()
  .trim()
  .min(1)
  .max(240)
  .regex(/^[^/\\\x00-\x1f\x7f]+$/)
  .refine((name) => name !== '.' && name !== '..')
const attachment = obj({ id: z.uuid(), name: fileName, mediaType: text, kind: z.enum(['file', 'image']), size: count })
const attachmentIds = z
  .array(z.uuid())
  .max(8)
  .refine((ids) => new Set(ids).size === ids.length)
const attachmentKey = target.extend({ id: z.uuid() })
const draft = target.extend({ text: z.string().max(262144), attachmentIds, revision: count })
const actor = z.enum(['user', 'parent', 'system'])
const exchange = { exchangeId: z.uuid().optional() }
const options = obj({ ...selection, folder: text, mode, depth: count.max(32) })
const agent = options.extend({
  revision,
  profile: profile.optional(),
  id,
  parent: id.nullable(),
  kind: z.enum(['main', 'canvas', 'delegated']),
  status,
})
const link = obj({ from: id, to: id })
const local = obj({ agentId: id, taskId: id })
const message = local.extend({
  ...exchange,
  attachments: z.array(attachment).optional(),
  role: z.enum(['user', 'assistant', 'tool']),
  content: z.string(),
  notice: notice.optional(),
})
const request = target.extend({ action, target: text, cwd: text.optional(), network: z.boolean().optional() })
const approval = request.extend({ id, notice })
const resolution = z.enum(['approved', 'denied', 'expired'])
const resolvedApproval = obj({
  id,
  agentId: id,
  kind: z.enum(['readSensitive', 'writeFile', 'runCommand', 'network', 'mergeWork']),
  subject: text,
  reason: notice,
  folder: text.nullable(),
  network: z.boolean().optional(),
  decision: resolution,
  actor: actor.optional(),
  requestedAt: z.iso.datetime(),
  resolvedAt: z.iso.datetime(),
  sequence: count,
})
const favoriteModelId = z
  .string()
  .min(1)
  .max(362)
  .regex(/^[^\s\p{Cc}]+$/u)
  .refine((value) => {
    const parts = value.split('::')
    return parts.length <= 2 && parts.every((part) => part.length > 0 && part.length <= 180)
  })
const favoriteModels = z
  .array(favoriteModelId)
  .max(100)
  .refine((models) => new Set(models).size === models.length)
const preferences = obj({
  revision,
  favoriteModels,
  locale: z.enum(['system', 'en', 'es', 'ru', 'pt-BR']),
  theme: z.enum(['system', 'light', 'dark']),
  motion: z.enum(['system', 'reduced', 'full']),
  onboarding: obj({
    step: z.enum(['welcome', 'providers', 'model', 'permissions', 'import', 'privacy']),
    completed: z.boolean(),
  }).nullable(),
})
const policy = obj({
  revision,
  sensitive: z.array(text),
  rules: z.array(
    obj({
      agentId: id.optional(),
      kind: z.enum(['folder', 'command', 'domain']),
      value: text,
      action: action.optional(),
      decision,
    }),
  ),
})
const config = obj({
  revision,
  id,
  baseURL: z
    .url()
    .refine((value) => {
      const url = new URL(value)
      return (
        !url.username &&
        !url.password &&
        !url.search &&
        !url.hash &&
        (url.protocol === 'https:' ||
          (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))
      )
    })
    .optional(),
  executable: text.optional(),
  args: z
    .array(
      z
        .string()
        .regex(/^[a-zA-Z0-9._-]+$/)
        .max(80),
    )
    .max(16)
    .optional(),
})
const pricing = obj({
  input: z.number().nonnegative(),
  output: z.number().nonnegative(),
  cached: z.number().nonnegative(),
})
const creditLimit = obj({ credits: amount, window: z.enum(['day', 'month', 'session']) }).nullable()
const settings = obj({
  revision,
  limit: creditLimit,
  presets: obj({ small: amount, medium: amount, large: amount }),
  prices: z.record(id, pricing),
})
const usage = obj({
  input: count.optional(),
  output: count.optional(),
  cached: count.optional(),
  usd: z.number().nonnegative().optional(),
  milliseconds: z.number().nonnegative(),
})
const balance = local.extend({
  parentTask: id.nullable(),
  granted: amount,
  spent: z.number(),
  remaining: z.number(),
  closed: z.boolean(),
})
const charge = local.extend({
  ...selection,
  usage,
  credits: z.number().nonnegative(),
  source: z.enum(['reported', 'tokens', 'estimate']),
})
const task = local.extend({ parentTask: id.nullable(), granted: amount })
const tools = obj({ taskId: id, tool: text, callId: id })
const reply = local.extend({ ...exchange, answer: z.string(), notice: notice.optional() })
const provider = config.extend({
  kind: z.enum(['api', 'harness', 'plugin']),
  capabilities: obj({ login: z.boolean() }),
  detected: z.boolean(),
  hasKey: z.boolean(),
  models: z.array(text),
  limitations: z.array(notice),
  enforceableModes: z.array(mode),
  attachmentTypes: z.array(text).optional(),
})
const suggestion = target.extend({ content: text })
const graph = obj({ agents: z.array(agent), links: z.array(link) })

const creditWindow = obj({
  period: text,
  limit: creditLimit,
  spent: z.number(),
  through: z.number(),
  used: z.number(),
  paused: z.boolean(),
})
const creditStatus = obj({
  window: creditWindow,
  settings,
  spent: z.number(),
  paused: z.boolean(),
  balances: z.array(balance),
  defaultLimit: creditLimit,
  configured: z.boolean(),
})

export const aiEvents = {
  'preferences.changed': preferences.extend({ favoriteModels: favoriteModels.default(() => []) }),
  'draft.changed': target.extend({ revision: count, present: z.boolean() }),
  'credits.window': creditWindow,
  'agent.created': agent,
  'agent.updated': agent,
  'agent.deleted': target,
  'agent.connected': link,
  'agent.disconnected': link,
  'agent.status': target.extend({ status }),
  'agent.message': message,
  'agent.delta': local.extend({ ...exchange, text: z.string() }),
  'agent.notice': target.extend({ notice }),
  'agent.suggestion': suggestion,
  'agent.delegated': link.extend({ taskId: id }),
  'agent.asked': link.extend({ ...exchange, taskId: id.optional(), question: text }),
  'agent.consulted': link.extend({ ...exchange, taskId: id.optional(), question: text }),
  'task.started': task,
  'task.completed': reply,
  'task.stopped': local.extend({
    ...exchange,
    actor: actor.optional(),
    cause: z.enum(['stop', 'stopAll', 'parent', 'shutdown', 'recovery', 'permissions']).optional(),
  }),
  'task.failed': local.extend({ ...exchange, notice }),
  'tool.started': tools,
  'tool.completed': tools.extend({ success: z.boolean() }),
  'provider.configured': config,
  'provider.keyChanged': obj({ id, hasKey: z.boolean() }),
  'permissions.changed': policy,
  'approval.requested': approval,
  'approval.resolved': obj({ id, actor: actor.optional(), allowed: z.boolean(), decision: resolution.optional() }),
  'credits.settings': settings,
  'credits.charged': charge,
  'credits.granted': local.extend({ credits: amount, parentTask: id.nullable() }),
  'credits.embedding': obj({ ...selection, input: count, credits: z.number().nonnegative() }),
  'credits.returned': local.extend({ credits: z.number() }),
  'credits.warning': obj({ notice }),
  'credits.paused': obj({ notice }),
  'credits.confirmed': obj({ through: z.number() }),
}

export const workspaceSnapshot = graph.extend({
  sequence: count,
  preferences,
  approvals: z.array(approval),
  approvalHistory: z.array(resolvedApproval),
  credits: creditStatus,
})

export const aiMethods = {
  'attachments.upload': {
    params: target.extend({ name: fileName, mediaType: text.max(120), data: z.base64().min(1).max(5592408) }),
    result: attachment,
  },
  'attachments.get': { params: attachmentKey, result: attachment.extend({ data: z.base64() }) },
  'attachments.discard': { params: attachmentKey, result: ok },
  'drafts.get': { params: target, result: draft },
  'drafts.save': { params: draft, result: draft },
  'drafts.clear': { params: target.extend({ revision: count }), result: draft },
  'preferences.get': { params: empty, result: preferences },
  'preferences.update': { params: preferences.partial(), result: preferences },
  'approvals.history': {
    params: obj({
      agentId: id.optional(),
      beforeSequence: count.optional(),
      limit: z.int().positive().max(1000).optional(),
    }),
    result: z.array(resolvedApproval),
  },
  'credits.setLimit': { params: obj({ limit: creditLimit, revision }), result: creditStatus },
  'sandbox.status': { params: empty, result: obj({ available: z.boolean() }) },
  'providers.list': { params: empty, result: z.array(provider) },
  'providers.configure': { params: config, result: ok },
  'providers.setKey': { params: obj({ id, key: text }), result: ok },
  'providers.deleteKey': { params: obj({ id }), result: ok },
  'agents.list': { params: empty, result: graph },
  'agents.create': { params: options.partial().extend({ parent: id, profile: profile.optional() }), result: agent },
  'agents.update': {
    params: options.partial().extend({ agentId: id, profile: profile.optional(), revision }),
    result: agent,
  },
  'agents.connect': { params: link, result: ok },
  'agents.disconnect': { params: link, result: ok },
  'agents.deleteBranch': { params: target.extend({ revision }), result: obj({ agentIds: z.array(id) }) },
  'agents.delete': { params: target, result: ok },
  'agents.send': {
    params: target
      .extend({
        message: z.string(),
        attachmentIds: attachmentIds.optional(),
        draftRevision: count.optional(),
        preset: preset.optional(),
        switched: z.boolean().optional(),
      })
      .refine((v) => v.message.trim() || v.attachmentIds?.length),
    result: local,
  },
  'agents.delegate': {
    params: options
      .partial()
      .extend({ agentId: id, childId: id.optional(), message: text, preset, revision, profile: profile.optional() }),
    result: local,
  },
  'agents.askParent': { params: target.extend({ question: text }), result: local.extend({ exchangeId: z.uuid() }) },
  'agents.consult': { params: link.extend({ question: text }), result: local.extend({ exchangeId: z.uuid() }) },
  'agents.stop': { params: target, result: ok },
  'agents.stopAll': { params: empty, result: ok },
  'agents.context': { params: target, result: z.array(message) },
  'agents.history': { params: target.extend({ after: count.optional() }), result: z.array(z.json()) },
  'permissions.get': { params: empty, result: policy },
  'permissions.set': { params: policy, result: ok },
  'permissions.check': { params: request, result: decision },
  'permissions.mode': { params: target.extend({ mode, revision }), result: agent },
  'approvals.list': { params: empty, result: z.array(approval) },
  'approvals.resolve': { params: obj({ id, allowed: z.boolean() }), result: ok },
  'credits.status': {
    params: empty,
    result: creditStatus,
  },
  'credits.configure': { params: settings, result: ok },
  'credits.grant': { params: obj({ taskId: id, credits: amount }), result: balance },
  'credits.confirm': { params: empty, result: ok },
}

export type AgentProfile = z.infer<typeof profile>
export type Attachment = z.infer<typeof attachment>
export type AgentDraft = z.infer<typeof draft>
export type CreditWindow = z.infer<typeof creditWindow>
export type Agent = z.infer<typeof agent>
export type AgentStatus = z.infer<typeof status>
export type Notice = z.infer<typeof notice>
export type Policy = z.infer<typeof policy>
export type ResolvedApproval = z.infer<typeof resolvedApproval>
export type InterfacePreferences = z.infer<typeof preferences>
export type Approval = z.infer<typeof approval>
export type PermissionRequest = z.infer<typeof request>
export type Usage = z.infer<typeof usage>
export type Balance = z.infer<typeof balance>
export type CreditSettings = z.infer<typeof settings>
export type ProviderConfig = z.infer<typeof config>
export type AgentMessage = z.infer<typeof message>
export type Preset = z.infer<typeof preset>
