import type { Graph } from './ai/graph.js'
import type { AgentDraft, EventDraft, Params, InterfacePreferences } from '@endash/protocol'
import type { Composer } from './store/composer.js'
import { Rejected } from './ai/errors.js'
import { nextRevision } from './revision.js'
import type { EventBus } from './events.js'
import type { MethodRegistry } from './protocol/registry.js'

export class UserPreferences {
  private state: InterfacePreferences = {
    revision: 0,
    favoriteModels: [],
    locale: 'system',
    theme: 'system',
    motion: 'system',
    sound: 'on',
    onboarding: null,
  }

  constructor(
    private readonly events: EventBus,
    methods: MethodRegistry,
    private readonly composer: Composer,
    graph: Graph,
  ) {
    events.subscribe(0, (event) => {
      if (event.type === 'preferences.changed') this.state = { revision: 0, ...event.payload }
    })
    methods.register('attachments.upload', (input) => {
      graph.get(input.agentId)
      return composer.upload(input)
    })
    methods.register('attachments.get', ({ agentId, id }) => {
      const file = composer.get(agentId, id)
      return { ...file, data: file.data.toString('base64') }
    })
    methods.register('attachments.discard', ({ agentId, id }) => {
      composer.discard(agentId, id)
      return true
    })
    methods.register('drafts.get', ({ agentId }) => {
      graph.get(agentId)
      return composer.draft(agentId)
    })
    methods.register('drafts.save', (input) => {
      graph.get(input.agentId)
      return this.save(input)
    })
    methods.register('drafts.clear', (input) => {
      graph.get(input.agentId)
      return this.save({ ...input, text: '', attachmentIds: [] })
    })
    methods.register('preferences.get', () => this.current)
    methods.register('preferences.update', (patch) => {
      const next = { ...this.state, ...patch, revision: nextRevision(this.state.revision, patch.revision) }
      events.publish({ type: 'preferences.changed', payload: next })
      return this.current
    })
  }

  private save(input: AgentDraft, events: EventDraft[] = []) {
    const { agentId, text, attachmentIds, revision } = input
    const present = !!(text || attachmentIds.length)
    events.push({ type: 'draft.changed', agentId, payload: { agentId, present, revision: revision + 1 } })
    this.events.publishMany(events, () => this.composer.save(input))
    return { ...input, revision: revision + 1 }
  }

  prepare({ agentId, draftRevision, message, attachmentIds = [] }: Params<'agents.send'>) {
    if (draftRevision !== undefined) {
      const draft = this.composer.draft(agentId)
      if (
        draft.revision !== draftRevision ||
        draft.text !== message ||
        JSON.stringify(draft.attachmentIds) !== JSON.stringify(attachmentIds)
      )
        throw new Rejected('settings.conflict', { revision: draft.revision })
    }
    return this.composer.load(agentId, attachmentIds)
  }

  sent(event: EventDraft, agentId: string, revision: number) {
    this.save({ agentId, revision, text: '', attachmentIds: [] }, [event])
  }

  get current() {
    return this.state
  }
}
