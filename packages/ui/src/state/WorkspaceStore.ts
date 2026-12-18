import { createStore, type StoreApi } from "zustand/vanilla";
import type { WorkspaceEvent } from "../data/events";
import type {
  Agent,
  AgentId,
  ApprovalRequest,
  Attachment,
  ConversationItem,
  ConversationKind,
  UsageOverview,
  Link,
  ModelOption,
  Party,
  PermissionMode,
  ResolvedApproval,
  WorkspaceSnapshot,
} from "../data/types";
import { EMPTY_USAGE } from "../data/types";

export type WorkspaceStatus = "loading" | "ready" | "failed";

export interface WorkspaceState {
  readonly status: WorkspaceStatus;
  readonly failure: string | null;
  readonly sequence: number;
  readonly mainAgentId: AgentId | null;
  readonly agents: Readonly<Record<AgentId, Agent>>;
  readonly agentOrder: readonly AgentId[];
  readonly links: readonly Link[];
  readonly conversation: Readonly<Record<AgentId, readonly ConversationItem[]>>;
  readonly streaming: Readonly<Record<AgentId, string>>;
  readonly approvals: readonly ApprovalRequest[];
  readonly approvalHistory: readonly ResolvedApproval[];
  readonly permissionMode: PermissionMode;
  readonly usage: UsageOverview;
  readonly models: readonly ModelOption[];
}

interface ItemDraft {
  readonly agentId: AgentId;
  readonly direction: ConversationItem["direction"];
  readonly kind: ConversationKind;
  readonly counterpart: Party | null;
  readonly text: string;
  readonly attachments?: readonly Attachment[];
  readonly answer?: boolean;
}

const EMPTY_STATE: WorkspaceState = {
  status: "loading",
  failure: null,
  sequence: 0,
  mainAgentId: null,
  agents: {},
  agentOrder: [],
  links: [],
  conversation: {},
  streaming: {},
  approvals: [],
  approvalHistory: [],
  permissionMode: "readFreely",
  usage: EMPTY_USAGE,
  models: [],
};

export class WorkspaceStore {
  readonly api: StoreApi<WorkspaceState>;

  constructor(initial: WorkspaceState = EMPTY_STATE) {
    this.api = createStore<WorkspaceState>(() => initial);
  }

  get state(): WorkspaceState {
    return this.api.getState();
  }

  markLoading(): void {
    this.api.setState({ status: "loading", failure: null });
  }

  markFailed(reason: string): void {
    this.api.setState({ status: "failed", failure: reason });
  }

  hydrate(snapshot: WorkspaceSnapshot): void {
    const agents: Record<AgentId, Agent> = {};
    for (const agent of snapshot.agents) agents[agent.id] = agent;
    const conversation: Record<AgentId, ConversationItem[]> = {};
    for (const item of snapshot.conversation) {
      const list = conversation[item.agentId] ?? [];
      list.push(item);
      conversation[item.agentId] = list;
    }
    for (const list of Object.values(conversation)) list.sort((a, b) => a.at - b.at);
    this.api.setState({
      status: "ready",
      failure: null,
      sequence: snapshot.sequence,
      mainAgentId: snapshot.mainAgentId,
      agents,
      agentOrder: snapshot.agents.map((agent) => agent.id),
      links: [...snapshot.links],
      conversation,
      streaming: {},
      approvals: [...snapshot.approvals],
      approvalHistory: snapshot.approvalHistory ? WorkspaceStore.mergeHistory([], snapshot.approvalHistory) : WorkspaceStore.historyFrom(conversation),
      permissionMode: snapshot.permissionMode,
      usage: snapshot.usage,
      models: snapshot.models,
    });
  }

  toSnapshot(): WorkspaceSnapshot {
    const state = this.state;
    return {
      sequence: state.sequence,
      mainAgentId: state.mainAgentId ?? "",
      agents: state.agentOrder.map((id) => state.agents[id]).filter((agent): agent is Agent => Boolean(agent)),
      links: state.links,
      conversation: Object.values(state.conversation).flat(),
      approvals: state.approvals,
      permissionMode: state.permissionMode,
      usage: state.usage,
      models: state.models,
    };
  }

  apply(event: WorkspaceEvent): boolean {
    if (event.sequence <= this.state.sequence) return false;
    const next = this.reduce(this.state, event);
    this.api.setState({ ...next, sequence: event.sequence });
    return true;
  }

  private reduce(state: WorkspaceState, event: WorkspaceEvent): WorkspaceState {
    switch (event.type) {
      case "agentCreated": {
        const items: ItemDraft[] = [];
        if (event.by.kind === "agent") {
          items.push({
            agentId: event.by.id,
            direction: "sent",
            kind: "createAgent",
            counterpart: { kind: "agent", id: event.agent.id },
            text: event.agent.name,
          });
          items.push({
            agentId: event.agent.id,
            direction: "received",
            kind: "createAgent",
            counterpart: { kind: "agent", id: event.by.id },
            text: event.agent.name,
          });
        }
        return this.withItems(
          {
            ...state,
            agents: { ...state.agents, [event.agent.id]: event.agent },
            ...(event.agent.origin === "main" && (state.mainAgentId === null || state.mainAgentId === event.agent.id)
              ? { mainAgentId: event.agent.id, permissionMode: event.agent.permissionMode }
              : {}),
            agentOrder: state.agentOrder.includes(event.agent.id)
              ? state.agentOrder
              : [...state.agentOrder, event.agent.id],
          },
          event,
          items,
        );
      }
      case "agentUpdated": {
        const current = state.agents[event.agent.id];
        if (!current) return state;
        return {
          ...state,
          agents: { ...state.agents, [current.id]: event.agent },
          permissionMode: current.id === state.mainAgentId || (state.mainAgentId === null && event.agent.origin === "main") ? event.agent.permissionMode : state.permissionMode,
        };
      }
      case "linkRemoved":
        return {
          ...state,
          links: state.links.filter(
            (link) => !((link.from === event.from && link.to === event.to) || (link.from === event.to && link.to === event.from)),
          ),
        };
      case "taskSent":
        return this.withExchange(state, event, "sendTask", event.from, event.to, event.text);
      case "resultReturned":
        return this.withExchange(state, event, "returnResult", event.from, event.to, event.text);
      case "questionAsked":
        return this.withExchange(state, event, "askParent", event.from, event.to, event.text);
      case "consulted": {
        const withLink = this.ensureLink(state, event.from, event.to);
        return this.withExchange(withLink, event, "consult", event.from, event.to, event.text, event.phase === "answer");
      }
      case "messageSent": {
        if (event.from.kind === "agent" && state.streaming[event.from.id] !== undefined) {
          const streaming = { ...state.streaming };
          delete streaming[event.from.id];
          state = { ...state, streaming };
        }
        const items: ItemDraft[] = [];
        if (event.from.kind === "agent") {
          items.push({
            agentId: event.from.id,
            direction: "sent",
            kind: "message",
            counterpart: event.to,
            text: event.text,
            attachments: event.attachments,
          });
        }
        if (event.to.kind === "agent") {
          items.push({
            agentId: event.to.id,
            direction: "received",
            kind: "message",
            counterpart: event.from,
            text: event.text,
            attachments: event.attachments,
          });
        }
        return this.withItems(state, event, items);
      }
      case "stateChanged": {
        const agent = state.agents[event.agentId];
        if (!agent) return state;
        const updated = {
          ...state,
          agents: { ...state.agents, [agent.id]: { ...agent, state: event.state, activity: event.activity } },
        };
        if (event.cause === "agent") return updated;
        return this.withItems(updated, event, [
          { agentId: agent.id, direction: "received", kind: "stopped", counterpart: { kind: "user" }, text: event.cause },
        ]);
      }
      case "spendChanged": {
        const agent = state.agents[event.agentId];
        if (!agent) return state;
        return {
          ...state,
          agents: {
            ...state.agents,
            [agent.id]: { ...agent, spend: event.spend, contextUsage: event.contextUsage },
          },
        };
      }
      case "conversationPrepended": {
        if (!state.agents[event.agentId]) return state;
        const current = state.conversation[event.agentId] ?? [];
        const known = new Set(current.map((item) => item.id));
        const older = event.items.filter((item) => !known.has(item.id));
        if (older.length === 0) return state;
        return { ...state, conversation: { ...state.conversation, [event.agentId]: [...older, ...current] } };
      }
      case "approvalHistoryLoaded":
        return { ...state, approvalHistory: WorkspaceStore.mergeHistory(state.approvalHistory, event.entries) };
      case "usageChanged":
        return { ...state, usage: event.usage };
      case "approvalRequested":
        if (state.approvals.some((approval) => approval.id === event.approval.id)) return state;
        return { ...state, approvals: [...state.approvals, event.approval] };
      case "approvalResolved": {
        const approval = state.approvals.find((candidate) => candidate.id === event.approvalId);
        if (!approval) return state;
        const remaining = state.approvals.filter((candidate) => candidate.id !== event.approvalId);
        const resolved: ResolvedApproval = {
          id: approval.id,
          agentId: approval.agentId,
          kind: approval.kind,
          subject: approval.subject,
          decision: event.decision,
          requestedAt: approval.at,
          resolvedAt: event.at,
          ...(event.actor ? { actor: event.actor } : {}),
        };
        const next = { ...state, approvals: remaining, approvalHistory: [...state.approvalHistory, resolved] };
        if (event.decision === "expired" || (event.actor && event.actor !== "user")) return next;
        return this.withItems(next, event, [
          {
            agentId: approval.agentId,
            direction: "received",
            kind: event.decision,
            counterpart: { kind: "user" },
            text: approval.subject,
          },
        ]);
      }
      case "noticeRaised":
        return state;
      case "replyStreamed": {
        if (!state.agents[event.agentId]) return state;
        const streaming = { ...state.streaming };
        if (event.text) streaming[event.agentId] = event.text;
        else delete streaming[event.agentId];
        return { ...state, streaming };
      }
      case "linkCreated":
        if (state.links.some((link) => link.id === event.link.id)) return state;
        return { ...state, links: [...state.links, event.link] };
      case "agentDeleted": {
        const removed = new Set(event.agentIds);
        const agents: Record<AgentId, Agent> = {};
        for (const [id, agent] of Object.entries(state.agents)) {
          if (!removed.has(id)) agents[id] = agent;
        }
        const conversation: Record<AgentId, readonly ConversationItem[]> = {};
        for (const [id, items] of Object.entries(state.conversation)) {
          if (!removed.has(id)) conversation[id] = items;
        }
        const streaming: Record<AgentId, string> = {};
        for (const [id, text] of Object.entries(state.streaming)) {
          if (!removed.has(id)) streaming[id] = text;
        }
        return {
          ...state,
          agents,
          conversation,
          streaming,
          agentOrder: state.agentOrder.filter((id) => !removed.has(id)),
          links: state.links.filter((link) => !removed.has(link.from) && !removed.has(link.to)),
          approvals: state.approvals.filter((approval) => !removed.has(approval.agentId)),
          approvalHistory: state.approvalHistory.filter((approval) => !removed.has(approval.agentId)),
        };
      }
    }
  }

  private static mergeHistory(current: readonly ResolvedApproval[], entries: readonly ResolvedApproval[]): ResolvedApproval[] {
    const byId = new Map(current.map((entry) => [entry.id, entry]));
    for (const entry of entries) byId.set(entry.id, { ...byId.get(entry.id), ...entry });
    return [...byId.values()].sort((a, b) => a.resolvedAt - b.resolvedAt);
  }

  private static historyFrom(conversation: Readonly<Record<AgentId, readonly ConversationItem[]>>): ResolvedApproval[] {
    const history: ResolvedApproval[] = [];
    for (const items of Object.values(conversation)) {
      for (const item of items) {
        if (item.kind !== "approved" && item.kind !== "denied") continue;
        history.push({
          id: item.id,
          agentId: item.agentId,
          kind: null,
          subject: item.text,
          decision: item.kind,
          requestedAt: null,
          resolvedAt: item.at,
        });
      }
    }
    return history.sort((a, b) => a.resolvedAt - b.resolvedAt);
  }

    private ensureLink(state: WorkspaceState, from: AgentId, to: AgentId): WorkspaceState {
    const exists = state.links.some(
      (link) => (link.from === from && link.to === to) || (link.from === to && link.to === from),
    );
    if (exists) return state;
    return { ...state, links: [...state.links, { id: `link:${from}:${to}`, from, to }] };
  }

  private withExchange(
    state: WorkspaceState,
    event: WorkspaceEvent,
    kind: ConversationKind,
    from: AgentId,
    to: AgentId,
    text: string,
    answer = false,
  ): WorkspaceState {
    return this.withItems(state, event, [
      { agentId: from, direction: "sent", kind, counterpart: { kind: "agent", id: to }, text, answer },
      { agentId: to, direction: "received", kind, counterpart: { kind: "agent", id: from }, text, answer },
    ]);
  }

  private withItems(state: WorkspaceState, event: WorkspaceEvent, drafts: readonly ItemDraft[]): WorkspaceState {
    if (drafts.length === 0) return state;
    const conversation: Record<AgentId, readonly ConversationItem[]> = { ...state.conversation };
    for (const draft of drafts) {
      if (!state.agents[draft.agentId]) continue;
      const item: ConversationItem = {
        id: `${event.sequence}:${draft.agentId}:${draft.direction}`,
        agentId: draft.agentId,
        direction: draft.direction,
        kind: draft.kind,
        counterpart: draft.counterpart,
        text: draft.text,
        attachments: draft.attachments ?? [],
        at: event.at,
        ...(draft.answer ? { answer: true } : {}),
      };
      conversation[draft.agentId] = [...(conversation[draft.agentId] ?? []), item];
    }
    return { ...state, conversation };
  }
}

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
