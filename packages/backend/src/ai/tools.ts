import type { Services } from '../services.js'
import { budgetRequest, budgetPreset, memoryInput, serviceMethods } from '@endash/protocol'
import { readFileSync, lstatSync, openSync, closeSync, constants, fstatSync, realpathSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { z } from 'zod'
import { defineManifest, type Json } from '@endash/plugin-sdk'
import type { Extensions } from '../extensions/registry.js'
import type { ProtectedCore } from '../core/index.js'
import { canonical } from '../core/permissions.js'
import type { Home } from '../home.js'
import type { TrustedPlugin } from '../plugins/trusted.js'
import type { Invocation } from './contracts.js'
import { within } from './graph.js'
import { Rejected } from './errors.js'
import { Shell } from './shell.js'

const text = z.string().min(1)
const schemas = {
  requestBudget: budgetRequest,
  budgetDecision: z
    .strictObject({
      requestId: text,
      decision: z.enum(['grant', 'finish']),
      amount: z.number().positive().optional(),
    })
    .refine((v) => (v.decision === 'grant') === (v.amount !== undefined)),
  grant: z.strictObject({ childId: text, amount: z.number().positive(), unit: z.enum(['usd', 'percent', 'tokens']) }),
  skills: z.strictObject({}),
  skill: z.strictObject({ id: text }),
  remember: memoryInput.omit({ id: true }),
  search: serviceMethods['memory.search'].params,
  recall: serviceMethods['memory.recall'].params,
  forget: serviceMethods['memory.forget'].params,
  compact: z.strictObject({ summary: text, switched: z.boolean().optional() }),
  read: z.strictObject({ path: text }),
  write: z.strictObject({ path: text, content: z.string() }),
  edit: z.strictObject({ path: text, before: text, after: z.string() }),
  shell: z.strictObject({
    command: text,
    cwd: text.optional(),
    network: z.boolean().optional(),
    timeoutMs: z.int().positive().max(3600000).optional(),
  }),
  delegate: z.strictObject({
    message: text,
    name: z.string().trim().min(1).max(40).optional(),
    provider: text.optional(),
    model: text.optional(),
    childId: text.optional(),
    folder: text.optional(),
    depth: z.int().nonnegative().optional(),
    preset: budgetPreset,
    mode: z.enum(['ask', 'read', 'folder', 'full']).optional(),
  }),
  askParent: z.strictObject({ question: text }),
  consult: z.strictObject({ to: text, question: text }),
  connect: z.strictObject({ from: text, to: text }),
  models: z.strictObject({ provider: text.optional(), query: z.string().max(80).optional() }),
  finish: z.strictObject({ answer: text }),
  deleteAgent: z.strictObject({ childId: text }),
  team: z.strictObject({}),
  suggest: z.strictObject({ content: text }),
}
type Tool = keyof typeof schemas
const descriptions: Record<Tool, string> = {
  requestBudget: 'At the warning, ask your parent for more with a short reason and remaining work.',
  budgetDecision: 'Grant an amount in the child unit or choose finish without an amount.',
  grant: 'Grant more budget to an active direct child in its existing unit, within your available budget.',
  skills: 'List available skills and descriptions. Load only the skill relevant to this task.',
  skill: 'Read one skill by id and apply its guidance subject to your permissions.',
  remember: 'Save a durable fact. Exclude credentials. Link entities and mark outdated facts as superseded.',
  search: 'Find related memories. Use a specific query and recall a result by id for its complete record.',
  recall: 'Retrieve one memory by id. Follow archive links to recover compacted history.',
  forget: 'Retire an obsolete memory by id. Prior versions remain recoverable.',
  compact:
    'Summarize older turns. Preserve pending tasks and decisions. Only signal switched after a real subject change.',
  read: 'Read a UTF-8 file. Relative paths use your folder. Sensitive locations require authorization.',
  write: 'Create or replace a UTF-8 file. Prefer edit for a targeted change. User layer changes are committed.',
  edit: 'Replace one exact, unique occurrence of before with after. Read first to check the original text.',
  shell:
    'Run a command in cwd, defaulting to your folder. Outside paths require permission. Request network explicitly for commands needing connectivity. Full access uses a protected host view. Default timeout is 120000 milliseconds. Protected application data stays restricted.',
  delegate:
    'Delegate a focused task with a model, depth and preset. Give each new child a short name that says its role, since the user sees it on the canvas. API budgets count tokens, input plus output. Reading a 5000 token file uses about 5000 tokens before output. Plan budgets are percentage points in each window of that subscription. A move from 40 to 42 uses two points. Never infer plan usage from tokens. Use small for lookups and larger presets for deeper work and review. Fixed presets reserve at most your remaining budget in the same unit and return the rest. Use unlimited only when the work truly needs your entire remaining budget, since the child shares your balance, warnings and finish signal without a separate cap. Without a matching parent budget only global limits apply. Narrow folders, mode and depth. Reuse a child by childId.',
  askParent: 'Ask your direct parent for clarification. The response uses its existing context.',
  consult: 'Ask a connected agent for information only. Your task pays for its answer. It cannot take actions for you.',
  connect:
    'Connect two of your direct children by id so they can consult each other. Use it when they must share findings or coordinate.',
  finish: 'Return the final answer and end this task. Available even over budget.',
  models:
    'List models you can give a child, optionally for one provider or matching a query. To switch a child to another model, delegate to it again with its childId, provider and model.',
  deleteAgent:
    'Delete a finished delegated child only when you will not need it again. Canvas agents belong to the user.',
  team: 'List your direct children with id, name, model and status. Use it to find a child before delegate, connect, grant or deleteAgent. Those tools also accept the child name.',
  suggest: 'Propose a protected setting change for the user to apply. This never applies the change.',
}
const owner = 'endash.tools'

export class BuiltinTools implements TrustedPlugin {
  readonly manifest = defineManifest({
    id: owner,
    name: 'tools.title',
    version: '1.0.0',
    engine: '^1',
    permissions: [],
    backend: 'index.js',
    contributions: (Object.keys(schemas) as Tool[]).map((name) => ({
      kind: 'tool',
      id: name.toLowerCase(),
      description: descriptions[name],
      feature: name.toLowerCase(),
      input: Object.fromEntries(Object.keys(schemas[name].shape).map((key) => [key, 'json' as const])),
    })),
  })
  private readonly shell: Shell

  constructor(
    private readonly home: Home,
    private readonly core: ProtectedCore,
    private readonly services: Services,
    private readonly suggest: (agentId: string, content: string) => void,
  ) {
    this.shell = new Shell(services.workspaces)
  }

  activate(registry: Extensions) {
    for (const declaration of this.manifest.contributions) {
      if (declaration.kind !== 'tool') continue
      const name = (Object.keys(schemas) as Tool[]).find((key) => key.toLowerCase() === declaration.id)!
      registry.add('tool', {
        owner,
        id: owner + '.' + declaration.id,
        declaration,
        parameters: schemas[name],
        invoke: async (input, _, ctx) => {
          if (name === 'budgetDecision' && ctx?.decideBudget) {
            const { requestId, decision, amount } = schemas.budgetDecision.parse(input)
            return ctx.decideBudget(requestId, decision, amount)
          }
          if (!ctx || ctx.readOnly || name === 'budgetDecision') throw new Rejected('permissions.denied')
          if (ctx.overBudget() && ['write', 'edit', 'shell', 'delegate'].includes(name))
            throw new Rejected('usage.heavyActionBlocked')
          const data = schemas[name].parse(input)
          const { memory, context } = this.services
          switch (name) {
            case 'requestBudget':
              return ctx.requestBudget(budgetRequest.parse(input))
            case 'grant':
              return ctx.grant(String(input.childId), Number(input.amount), input.unit as 'usd' | 'percent' | 'tokens')
            case 'skills':
              return registry.list('skill').filter(({ skill }) => skill.enabled).map(({ skill: { content, enabled, removable, ...summary } }) => summary)
            case 'skill': {
              const entry = registry.get('skill', String(input.id))
              if (!entry || !entry.skill.enabled) throw new Rejected('skills.unknown')
              return entry.skill.content
            }
            case 'remember':
              return memory.write(schemas.remember.parse(input))
            case 'search':
              return memory.search(String(input.query), schemas.search.parse(input).limit)
            case 'recall':
              return memory.recall(String(input.id))
            case 'forget':
              memory.forget(String(input.id))
              return true
            case 'compact': {
              const cut = context.compact({ agentId: ctx.agent.id, ...schemas.compact.parse(input) })
              ctx.compacted = true
              return cut
            }
            case 'shell':
              return this.shell.run(
                String(input.command),
                ctx,
                typeof input.cwd === 'string' ? input.cwd : undefined,
                input.network === true,
                schemas.shell.parse(input).timeoutMs,
              )
            case 'delegate':
              return ctx.delegate(data)
            case 'askParent':
              return ctx.question(String(input.question))
            case 'consult':
              return ctx.question(String(input.question), String(input.to))
            case 'models':
              return this.services.catalog
                .search({ provider: typeof input.provider === 'string' ? input.provider : undefined, query: typeof input.query === 'string' ? input.query : '', limit: 40 })
                .models.map(({ provider, id, name, contextSize }) => ({ provider, model: id, name, contextSize }))
            case 'connect':
              ctx.link(String(input.from), String(input.to))
              return true
            case 'finish':
              return String(input.answer)
            case 'deleteAgent':
              ctx.remove(String(input.childId))
              return true
            case 'team':
              return ctx.team()
            case 'suggest':
              this.suggest(ctx.agent.id, String(input.content))
              return true
            default:
              return this.file(name, input, ctx)
          }
        },
      })
    }
  }

  private async file(name: 'read' | 'write' | 'edit', data: Record<string, Json>, ctx: Invocation) {
    const absolute = resolve(ctx.agent.folder, String(data.path))
    if (absolute.split('/').includes('.git')) throw new Rejected('permissions.denied')
    const path = canonical(absolute)
    const action = name === 'read' ? 'read' : 'write'
    if (name === 'edit' && !(await ctx.authorize('read', path))) throw new Rejected('permissions.denied')
    if (!(await ctx.authorize(action, path))) throw new Rejected('permissions.denied')
    ctx.signal.throwIfAborted()
    if (
      canonical(path) !== path ||
      this.core.permissions.check({ agentId: ctx.agent.id, action, target: path }) === 'deny'
    ) {
      throw new Rejected('permissions.pathChanged')
    }
    const target = this.services.workspaces.map(ctx.agent, ctx.taskId, path, name !== 'read')
    return this.services.workspaces.checkpoints.exclusive(dirname(target), async () => {
      ctx.signal.throwIfAborted()
      let content = String(data.content)
      if (name !== 'write') {
        const stat = lstatSync(target)
        if (!stat.isFile() || stat.size > 1048576 || stat.nlink !== 1) throw new Rejected('tools.invalidFile')
        const fd = openSync(target, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
        let original: string
        try {
          const actual = fstatSync(fd)
          if (
            actual.dev !== stat.dev ||
            actual.ino !== stat.ino ||
            actual.nlink !== 1 ||
            realpathSync('/proc/self/fd/' + fd) !== target
          )
            throw new Rejected('permissions.pathChanged')
          original = readFileSync(fd, 'utf8')
        } finally {
          closeSync(fd)
        }
        if (name === 'read') {
          ctx.sensitiveOutput = this.core.permissions.sensitive(path)
          return original
        }
        const parts = original.split(String(data.before))
        if (parts.length !== 2) throw new Rejected('tools.editNotUnique')
        content = parts.join(String(data.after))
      }
      this.services.workspaces.checkpoints.write(ctx.agent.id, ctx.taskId, target, content)
      if (within(this.home.app, path)) {
        const file = relative(this.home.app, path)
        this.core.history.snapshot(file)
      }
      return true
    })
  }
}
