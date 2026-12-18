import type {
  Agent as BackendAgent,
  Approval as BackendApproval,
  Attachment as BackendAttachment,
  BackendEvent,
  ResolvedApproval as BackendResolvedApproval,
  Result,
  TaskUsage,
  UsageLimits,
  UsageMeter,
  UsageStatus,
  Spending,
} from "@endash/protocol";
import { AgentGraph } from "../../state/AgentGraph";
import { WorkspaceStore } from "../../state/WorkspaceStore";
import {
  WorkspaceCommandError,
  type AttachmentStore,
  type DraftStore,
  type StoredDraft,
  type UploadedAttachment,
  type AgentWorkspaceSource,
  type ConnectInput,
  type CreateAgentInput,
  type SendMessageInput,
  type Unsubscribe,
  type WorkspaceEventListener,
} from "../AgentWorkspaceSource";
import type { WorkspaceEvent, WorkspaceEventDraft } from "../events";
import type {
  Agent,
  AgentId,
  AgentOrigin,
  AgentState,
  ApprovalKind,
  ApprovalRequest,
  ConversationItem,
  LocalizedText,
  AgentSpend,
  PermissionMode,
  ResolvedApproval,
  UsageOverview,
  WorkspaceSnapshot,
  BudgetUnit,
} from "../types";
import { EMPTY_USAGE, NO_SPEND } from "../types";
import type { BackendConnection, BackendEventEnvelope } from "./BackendConnection";
import { noteNewer } from "./revisions";
import { ModelDirectory } from "./ModelDirectory";
import { planWindowLabel } from "../planWindows";
import { NameBook } from "./NameBook";
import { UsageMapper } from "./UsageMapper";

type Draft = WorkspaceEventDraft;
type SnapshotResult = Result<"workspace.snapshot">;

const HISTORY_LIMIT = 300;
const PAGE_LIMIT = 200;

interface TaskInfo {
  readonly agentId: AgentId;
  readonly parentTask: string | null;
  parentAgent: AgentId | null;
  query: { readonly to: AgentId; readonly consult: boolean; readonly exchangeId: string | null } | null;
  pendingUser: string | null;
  streamed: string;
  readonly userSend: boolean;
  replied: boolean;
}

type ProviderStatus = UsageStatus["providers"][number];

export type AgentLabeler = (origin: AgentOrigin, index: number) => string;

export interface ProtocolWorkspaceOptions {
  readonly names?: NameBook;
  readonly label?: AgentLabeler;
}

export const FROM_BACKEND_MODE: Readonly<Record<BackendAgent["mode"], PermissionMode>> = {
  ask: "askEverything",
  read: "readFreely",
  folder: "freeInFolder",
  full: "fullAccess",
};

export const BACKEND_MODES: Readonly<Record<PermissionMode, BackendAgent["mode"]>> = {
  askEverything: "ask",
  readFreely: "read",
  freeInFolder: "folder",
  fullAccess: "full",
};

const ACTIONS: Readonly<Record<BackendApproval["action"], ApprovalKind>> = {
  read: "readSensitive",
  write: "writeFile",
  execute: "runCommand",
  network: "network",
};

function defaultLabel(origin: AgentOrigin, index: number): string {
  return origin === "main" ? "One" : `Agent ${index}`;
}

export function backendState(status: BackendAgent["status"]): AgentState {
  return status === "waiting" ? "waitingForYou" : status;
}

export class ProtocolWorkspaceSource implements AgentWorkspaceSource {
  private readonly mirror = new WorkspaceStore();
  private readonly listeners = new Set<WorkspaceEventListener>();
  private readonly tasks = new Map<string, TaskInfo>();
  private readonly current = new Map<AgentId, string>();
  private readonly expected = new Map<AgentId, number>();
  private readonly accounts = new Map<string, TaskUsage>();
  private readonly spending = new Map<AgentId, readonly Spending[]>();
  private readonly open = new Map<AgentId, Set<string>>();
  private readonly answered = new Set<string>();
  private readonly stopping = new Set<AgentId>();
  private readonly touched = new Set<string>();
  private readonly autoNamed = new Map<AgentId, { readonly origin: AgentOrigin; readonly index: number }>();
  private held: Draft[] | null = null;
  private boundary: ReturnType<typeof setTimeout> | null = null;
  private refreshing: ReturnType<typeof setTimeout> | null = null;
  private stoppingAll = 0;
  private readonly exchanges = new Map<string, string>();
  private readonly draftRevisions = new Map<AgentId, number>();
  private readonly draftListeners = new Set<(agentId: AgentId, revision: number) => void>();
  private readonly historyCursor = new Map<AgentId, number | null>();
  private globalCursor: number | null = null;
  private seeded: SnapshotResult | null = null;
  private loading: Promise<WorkspaceSnapshot> | null = null;
  readonly drafts: DraftStore;
  readonly attachmentStore: AttachmentStore;
  readonly supportsAttachments = true;
  private readonly names: NameBook;
  private readonly label: AgentLabeler;
  private readonly detach: Unsubscribe;
  private pending: BackendEventEnvelope[] | null = [];
  private sequence = 0;
  private created = 0;
  private usage: UsageOverview = EMPTY_USAGE;
  private limits: UsageLimits | null = null;
  private providerUsage: readonly ProviderStatus[] = [];
  private paused = false;

  constructor(
    private readonly connection: BackendConnection,
    private readonly directory: ModelDirectory,
    options: ProtocolWorkspaceOptions = {},
  ) {
    this.names = options.names ?? new NameBook();
    this.label = options.label ?? defaultLabel;
    const detachEvents = connection.listen((envelope) => this.receive(envelope));
    connection.seedWith(async (call) => {
      const snapshot = await call("workspace.snapshot", { limit: HISTORY_LIMIT });
      this.seeded = snapshot;
      this.globalCursor = snapshot.history.beforeSequence;
      for (const event of snapshot.history.events) this.receive({ event, live: false });
      return snapshot.sequence;
    });
    this.drafts = {
      load: (agentId) => this.loadDraft(agentId),
      save: (agentId, text, ids) => this.saveDraft(agentId, text, ids),
      clear: (agentId) => this.clearDraft(agentId),
      revision: (agentId) => this.draftRevisions.get(agentId) ?? 0,
      onChanged: (listener) => {
        this.draftListeners.add(listener);
        return () => {
          this.draftListeners.delete(listener);
        };
      },
    };
    this.attachmentStore = {
      upload: (agentId, file) => this.upload(agentId, file),
      discard: async (agentId, id) => {
        await this.connection.call("attachments.discard", { agentId, id });
      },
      content: async (agentId, id) => {
        const stored = await this.connection.call("attachments.get", { agentId, id });
        const bytes = Uint8Array.from(atob(stored.data), (char) => char.charCodeAt(0));
        return new Blob([bytes], { type: stored.mediaType });
      },
      accepts: (agentId) => {
        const agent = this.mirror.state.agents[agentId];
        const split = agent ? ModelDirectory.split(agent.model.id) : null;
        return split ? (this.directory.provider(split.provider)?.attachmentTypes ?? null) : null;
      },
    };
    const detachFaults = connection.onFault(() => {
      if (!this.pending) void this.reconcile().catch(() => {});
    });
    this.detach = () => {
      detachEvents();
      detachFaults();
    };
  }

  loadSnapshot(): Promise<WorkspaceSnapshot> {
    const running = this.loading ?? this.readSnapshot().finally(() => {
      this.loading = null;
    });
    this.loading = running;
    return running;
  }

  private async readSnapshot(): Promise<WorkspaceSnapshot> {
    await this.connection.open();
    await this.directory.load();
    await this.connection.caughtUp();
    const pending = this.pending ?? [];
    this.pending = null;
    this.held = [];
    for (const envelope of pending) this.handle(envelope.event, envelope.live);
    try {
      await this.reconcile();
    } catch (error) {
      this.held = null;
      throw error;
    }
    const held = this.held;
    this.held = null;
    if (held.length > 0) setTimeout(() => held.forEach((draft) => this.emit(draft)), 0);
    const snapshot = this.mirror.toSnapshot();
    const main = Object.values(this.mirror.state.agents).find((agent) => agent.origin === "main");
    return {
      ...snapshot,
      mainAgentId: main?.id ?? "main",
      permissionMode: main?.permissionMode ?? "readFreely",
      usage: this.usage,
      models: this.directory.options(),
    };
  }

  subscribe(listener: WorkspaceEventListener): Unsubscribe {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  dispose(): void {
    this.detach();
    this.listeners.clear();
    if (this.boundary) clearTimeout(this.boundary);
    this.boundary = null;
    if (this.refreshing) clearTimeout(this.refreshing);
    this.refreshing = null;
  }

  relabel(): void {
    for (const [agentId, label] of this.autoNamed) {
      const agent = this.mirror.state.agents[agentId];
      if (!agent || this.names.get(agentId)) continue;
      const name = this.label(label.origin, label.index);
      if (name !== agent.name) this.emit({ type: "agentUpdated", agent: { ...agent, name } });
    }
  }

  async sendMessage(input: SendMessageInput): Promise<void> {
    const message = input.text.trim();
    const attachmentIds = input.attachments.flatMap((attachment) => (attachment.id ? [attachment.id] : []));
    if (!message && attachmentIds.length === 0) return;
    this.expected.set(input.to, (this.expected.get(input.to) ?? 0) + 1);
    const draftRevision = this.draftRevisions.get(input.to);
    const preset = this.names.get(input.to)?.preset;
    try {
      await this.connection.call("agents.send", {
        agentId: input.to,
        message,
        ...(attachmentIds.length > 0 ? { attachmentIds } : {}),
        ...(draftRevision ? { draftRevision } : {}),
        ...(preset ? { preset } : {}),
      });
    } catch (error) {
      this.expected.set(input.to, Math.max(0, (this.expected.get(input.to) ?? 1) - 1));
      throw error;
    }
  }

  async createAgent(input: CreateAgentInput): Promise<AgentId> {
    const selection = ModelDirectory.split(input.modelId);
    if (!selection) throw new WorkspaceCommandError({ key: "core.commandError.providerMissing" });
    const name = input.name.trim();
    const profile = { name: name || this.label("canvas", this.created + 1), preset: input.budgetPresetId };
    const agent = await this.connection.call("agents.create", {
      parent: input.parentId,
      provider: selection.provider,
      model: selection.model,
      profile,
      ...(input.folder ? { folder: input.folder } : {}),
    });
    noteNewer(this.connection.revisions, `agent:${agent.id}`, agent.revision);
    const mirrored = this.mirror.state.agents[agent.id];
    this.names.set(agent.id, profile);
    this.autoNamed.delete(agent.id);
    if (mirrored && mirrored.name !== profile.name) this.emit({ type: "agentUpdated", agent: { ...mirrored, name: profile.name } });
    return agent.id;
  }

  async connect(input: ConnectInput): Promise<void> {
    await this.connection.call("agents.connect", { from: input.from, to: input.to });
  }

  async grantBudget(agentId: AgentId, amount: number, unit: BudgetUnit): Promise<void> {
    const taskId = this.current.get(agentId);
    const account = taskId ? this.accounts.get(taskId) : undefined;
    if (!taskId || !account || account.closed) throw new WorkspaceCommandError({ key: "core.commandError.noOpenTask" });
    const updated = await this.connection.call("usage.grant", { taskId, amount, unit });
    this.accounts.set(taskId, updated);
    this.pushSpend(agentId);
  }

  async disconnect(input: ConnectInput): Promise<void> {
    await this.connection.call("agents.disconnect", { from: input.from, to: input.to });
  }

  async approve(approvalId: string): Promise<void> {
    this.answered.add(approvalId);
    await this.connection.call("approvals.resolve", { id: approvalId, allowed: true });
  }

  async deny(approvalId: string): Promise<void> {
    this.answered.add(approvalId);
    await this.connection.call("approvals.resolve", { id: approvalId, allowed: false });
  }

  async stop(agentId: AgentId): Promise<void> {
    this.stopping.add(agentId);
    try {
      await this.connection.call("agents.stop", { agentId });
    } catch (error) {
      this.stopping.delete(agentId);
      throw error;
    }
  }

  async stopAll(): Promise<void> {
    this.stoppingAll = Date.now();
    await this.connection.call("agents.stopAll", {});
  }

  async deleteAgent(agentId: AgentId): Promise<void> {
    const result = await this.connection.call("agents.deleteBranch", {
      agentId,
      revision: this.connection.revisions.get(`agent:${agentId}`),
    });
    for (const id of result.agentIds) {
      this.names.forget(id);
      this.autoNamed.delete(id);
      this.connection.revisions.forget(`agent:${id}`);
      this.draftRevisions.delete(id);
    }
  }

  async loadConversationHistory(agentId: AgentId): Promise<boolean> {
    const before = this.historyCursor.has(agentId) ? this.historyCursor.get(agentId) : this.globalCursor;
    if (before === null || before === undefined) return false;
    let cursor: number | null = before;
    for (let attempt = 0; attempt < 10 && cursor !== null; attempt += 1) {
      const from: number = cursor;
      const page = await this.connection.call("events.history", { agentId, beforeSequence: from, limit: PAGE_LIMIT });
      cursor = page.beforeSequence;
      this.historyCursor.set(agentId, cursor);
      const items = page.events.flatMap((event) => this.historicItems(event, agentId));
      if (items.length > 0) {
        this.emit({ type: "conversationPrepended", agentId, items });
        break;
      }
    }
    return cursor !== null;
  }

  private historicItems(event: BackendEvent, agentId: AgentId): ConversationItem[] {
    const at = Date.parse(event.timestamp) || 0;
    const base = { id: `history:${event.sequence}:${agentId}`, agentId, at };
    if (event.type === "agent.message") {
      const content = event.payload.content.trim();
      const attachments = (event.payload.attachments ?? []).map((item) => this.toAttachment(item));
      if (event.payload.agentId !== agentId || event.payload.role === "tool" || (!content && attachments.length === 0)) return [];
      return event.payload.role === "user"
        ? [{ ...base, direction: "received", kind: "message", counterpart: { kind: "user" }, text: content, attachments }]
        : [{ ...base, direction: "sent", kind: "message", counterpart: { kind: "user" }, text: content, attachments }];
    }
    if (event.type === "agent.asked" || event.type === "agent.consulted") {
      const kind = event.type === "agent.asked" ? "askParent" : "consult";
      const { from, to, question } = event.payload;
      if (from === agentId) return [{ ...base, direction: "sent", kind, counterpart: { kind: "agent", id: to }, text: question, attachments: [] }];
      if (to === agentId) return [{ ...base, direction: "received", kind, counterpart: { kind: "agent", id: from }, text: question, attachments: [] }];
    }
    return [];
  }

  private toAttachment(item: BackendAttachment): { id: string; name: string; kind: "file" | "image"; size: number } {
    return { id: item.id, name: item.name, kind: item.kind, size: item.size };
  }

  private async upload(agentId: AgentId, file: File): Promise<UploadedAttachment> {
    const buffer = new Uint8Array(await file.arrayBuffer());
    let binary = "";
    for (let index = 0; index < buffer.length; index += 0x8000) {
      binary += String.fromCharCode(...buffer.subarray(index, index + 0x8000));
    }
    const stored = await this.connection.call("attachments.upload", {
      agentId,
      name: file.name,
      mediaType: file.type || "application/octet-stream",
      data: btoa(binary),
    });
    return { id: stored.id, name: stored.name, kind: stored.kind, size: stored.size, mediaType: stored.mediaType };
  }

  private async loadDraft(agentId: AgentId): Promise<StoredDraft> {
    const draft = await this.connection.call("drafts.get", { agentId });
    this.draftRevisions.set(agentId, draft.revision);
    const attachments = await Promise.all(
      draft.attachmentIds.map(async (id) => {
        try {
          const stored = await this.connection.call("attachments.get", { agentId, id });
          return [{ id, name: stored.name, kind: stored.kind, size: stored.size, mediaType: stored.mediaType }];
        } catch {
          return [];
        }
      }),
    );
    return { text: draft.text, attachments: attachments.flat(), revision: draft.revision };
  }

  private async saveDraft(agentId: AgentId, text: string, attachmentIds: readonly string[]): Promise<number> {
    const saved = await this.connection.call("drafts.save", {
      agentId,
      text,
      attachmentIds: [...attachmentIds],
      revision: this.draftRevisions.get(agentId) ?? 0,
    });
    this.draftRevisions.set(agentId, saved.revision);
    return saved.revision;
  }

  private async clearDraft(agentId: AgentId): Promise<void> {
    const cleared = await this.connection.call("drafts.clear", { agentId, revision: this.draftRevisions.get(agentId) ?? 0 });
    this.draftRevisions.set(agentId, cleared.revision);
  }

  async reconcile(): Promise<void> {
    const knownAgents = new Set(Object.keys(this.mirror.state.agents));
    const knownLinks = new Set(this.mirror.state.links.map((link) => ProtocolWorkspaceSource.pair(link.from, link.to)));
    const knownApprovals = new Set(this.mirror.state.approvals.map((approval) => approval.id));
    this.touched.clear();
    const seeded = this.seeded;
    this.seeded = null;
    const snapshot = seeded ?? (await this.connection.call("workspace.snapshot", { limit: 1 }));
    const graph = snapshot;
    const approvals = snapshot.approvals;
    const usage = snapshot.usage;
    const fresh = (key: string) => !this.touched.has(key);
    const listed = new Set(graph.agents.map((agent) => agent.id));
    const gone = Object.keys(this.mirror.state.agents).filter((id) => knownAgents.has(id) && !listed.has(id) && fresh(id));
    if (gone.length > 0) this.emit({ type: "agentDeleted", agentIds: gone });
    const now = Date.now();
    for (const agent of graph.agents) {
      if (!fresh(agent.id)) continue;
      const existing = this.mirror.state.agents[agent.id];
      if (!existing) {
        this.emit({ type: "agentCreated", agent: this.toAgent(agent, undefined, now), by: { kind: "user" } });
        continue;
      }
      const next = this.toAgent(agent, existing, now);
      if (
        next.permissionMode !== existing.permissionMode ||
        next.model.id !== existing.model.id ||
        next.folder !== existing.folder ||
        next.parentId !== existing.parentId ||
        next.delegationDepth !== existing.delegationDepth ||
        next.needsModel !== existing.needsModel
      ) {
        this.emit({ type: "agentUpdated", agent: next });
      }
      const state = backendState(agent.status);
      if (existing.state !== state) this.emit({ type: "stateChanged", agentId: agent.id, state, activity: null, cause: "agent" });
    }
    const listedLinks = new Set(graph.links.map((link) => ProtocolWorkspaceSource.pair(link.from, link.to)));
    for (const link of this.mirror.state.links) {
      const key = ProtocolWorkspaceSource.pair(link.from, link.to);
      if (knownLinks.has(key) && !listedLinks.has(key) && fresh(key)) this.emit({ type: "linkRemoved", from: link.from, to: link.to });
    }
    for (const link of graph.links) {
      const key = ProtocolWorkspaceSource.pair(link.from, link.to);
      const exists = this.mirror.state.links.some((candidate) => ProtocolWorkspaceSource.pair(candidate.from, candidate.to) === key);
      if (!exists && fresh(key)) this.emit({ type: "linkCreated", link: { id: `link:${key}`, ...link } });
    }
    const openApprovals = new Set(approvals.map((approval) => approval.id));
    for (const approval of this.mirror.state.approvals) {
      if (knownApprovals.has(approval.id) && !openApprovals.has(approval.id) && fresh(approval.id)) {
        this.emit({ type: "approvalResolved", approvalId: approval.id, decision: "expired" });
      }
    }
    for (const approval of approvals) {
      if (!fresh(approval.id)) continue;
      if (!this.mirror.state.approvals.some((candidate) => candidate.id === approval.id)) {
        this.emit({ type: "approvalRequested", approval: this.toApproval(approval, now) });
      }
    }
    if (snapshot.approvalHistory.length > 0) {
      this.emit({ type: "approvalHistoryLoaded", entries: snapshot.approvalHistory.map((entry) => this.toResolved(entry)) });
    }
    this.open.clear();
    this.applyStatus(usage, true);
    this.scheduleBoundary();
    await Promise.all(graph.agents.map((agent) => this.refreshContext(agent.id)));
  }

  private static pair(a: AgentId, b: AgentId): string {
    return a < b ? `${a}:${b}` : `${b}:${a}`;
  }

  private turns(agentId: AgentId): Set<string> {
    let set = this.open.get(agentId);
    if (!set) {
      set = new Set();
      this.open.set(agentId, set);
    }
    return set;
  }

  private pushTurn(agentId: AgentId, at = Date.now()): void {
    const agent = this.mirror.state.agents[agentId];
    if (!agent) return;
    const turnOpen = (this.open.get(agentId)?.size ?? 0) > 0;
    if ((agent.turnOpen === true) === turnOpen) return;
    this.emit({ type: "agentUpdated", agent: { ...agent, turnOpen } }, at);
  }

  private closeTurn(agentId: AgentId, taskId: string, at: number): void {
    const task = this.tasks.get(taskId);
    if (task?.streamed) {
      task.streamed = "";
      this.emit({ type: "replyStreamed", agentId, text: null }, at);
    }
    this.open.get(agentId)?.delete(taskId);
    this.pushTurn(agentId, at);
  }

  private scheduleBoundary(): void {
    if (this.boundary) clearTimeout(this.boundary);
    const now = new Date();
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
    const resets = this.usage.providers.flatMap((entry) => entry.windows.map((window) => window.resetAt ?? Infinity)).filter((at) => at > now.getTime());
    const next = Math.min(midnight, ...resets);
    const delay = Math.min(next - now.getTime() + 1000, 2_147_000_000);
    this.boundary = setTimeout(() => void this.refreshUsage(), delay);
  }

  private queueRefresh(): void {
    if (this.refreshing) return;
    this.refreshing = setTimeout(() => {
      this.refreshing = null;
      void this.refreshUsage();
    }, 300);
  }

  private async refreshUsage(): Promise<void> {
    try {
      this.applyStatus(await this.connection.call("usage.status", {}), false);
    } catch {
      return;
    } finally {
      this.scheduleBoundary();
    }
  }

  private applyStatus(status: UsageStatus, reset: boolean): void {
    this.limits = status.limits;
    noteNewer(this.connection.revisions, "limits", status.limits.revision);
    this.providerUsage = status.providers;
    this.paused = status.paused;
    this.accounts.clear();
    for (const account of status.tasks) {
      this.accounts.set(account.taskId, account);
      if (reset && !account.closed) this.turns(account.agentId).add(account.taskId);
    }
    this.spending.clear();
    for (const entry of status.agents) {
      this.spending.set(entry.agentId, entry.spending);
      this.current.set(entry.agentId, entry.lastTaskId);
    }
    this.publishUsage();
    for (const agent of Object.values(this.mirror.state.agents)) {
      if (reset) this.pushTurn(agent.id);
      this.pushSpend(agent.id);
    }
  }

  private publishUsage(at = Date.now()): void {
    const limits = this.limits;
    this.usage = {
      providers: UsageMapper.providers(this.providerUsage, limits),
      presets: limits ? limits.presets : this.usage.presets,
      usdDay: limits?.usd.day ?? null,
      usdMonth: limits?.usd.month ?? null,
      paused: this.paused,
    };
    this.emit({ type: "usageChanged", usage: this.usage }, at);
  }


  private receive(envelope: BackendEventEnvelope): void {
    if (this.pending) {
      this.pending.push(envelope);
      return;
    }
    this.handle(envelope.event, envelope.live);
  }

  private emit(draft: Draft, at = Date.now()): void {
    if (this.held && draft.type === "noticeRaised") {
      this.held.push(draft);
      return;
    }
    this.sequence += 1;
    const event = { ...draft, sequence: this.sequence, at } as WorkspaceEvent;
    this.mirror.apply(event);
    for (const listener of this.listeners) listener(event);
  }

  private handle(event: BackendEvent, live: boolean): void {
    const at = Date.parse(event.timestamp) || Date.now();
    const emit = (draft: Draft) => this.emit(draft, at);
    this.touch(event);
    switch (event.type) {
      case "server.started":
        if (live) void this.reconcile().catch(() => {});
        return;
      case "agent.created": {
        const existing = this.mirror.state.agents[event.payload.id];
        if (existing) {
          emit({ type: "agentUpdated", agent: this.toAgent(event.payload, existing, at) });
          return;
        }
        const agent = this.toAgent(event.payload, undefined, at);
        const by = event.payload.kind === "delegated" && event.payload.parent ? { kind: "agent" as const, id: event.payload.parent } : { kind: "user" as const };
        emit({ type: "agentCreated", agent, by });
        return;
      }
      case "agent.updated": {
        const existing = this.mirror.state.agents[event.payload.id];
        emit(existing ? { type: "agentUpdated", agent: this.toAgent(event.payload, existing, at) } : { type: "agentCreated", agent: this.toAgent(event.payload, undefined, at), by: { kind: "user" } });
        return;
      }
      case "agent.deleted":
        emit({ type: "agentDeleted", agentIds: [event.payload.agentId] });
        return;
      case "draft.changed": {
        const known = this.draftRevisions.get(event.payload.agentId) ?? 0;
        if (event.payload.revision <= known) return;
        for (const listener of this.draftListeners) listener(event.payload.agentId, event.payload.revision);
        return;
      }
      case "agent.connected": {
        const { from, to } = event.payload;
        const key = ProtocolWorkspaceSource.pair(from, to);
        if (this.mirror.state.links.some((link) => ProtocolWorkspaceSource.pair(link.from, link.to) === key)) return;
        emit({ type: "linkCreated", link: { id: `link:${key}`, from, to } });
        return;
      }
      case "agent.disconnected":
        emit({ type: "linkRemoved", from: event.payload.from, to: event.payload.to });
        return;
      case "agent.status": {
        const { agentId, status } = event.payload;
        const task = this.task(agentId);
        if (task && status !== "thinking") this.flush(task, at);
        const state = backendState(status);
        const agent = this.mirror.state.agents[agentId];
        if (!agent) return;
        emit({ type: "stateChanged", agentId, state, activity: state === "usingTool" ? agent.activity : null, cause: "agent" });
        return;
      }
      case "agent.message":
        this.message(event.payload, at, live);
        return;
      case "agent.delta": {
        const task = this.tasks.get(event.payload.taskId);
        if (!task) return;
        this.flush(task, at);
        if (!live || event.payload.agentId !== task.agentId || task.parentAgent) return;
        task.streamed += event.payload.text;
        emit({ type: "replyStreamed", agentId: task.agentId, text: task.streamed });
        return;
      }
      case "agent.notice":
        if (live) emit({ type: "noticeRaised", agentId: event.payload.agentId, tone: "warning", message: ModelDirectory.notice(event.payload.notice) });
        return;
      case "agent.suggestion":
        if (live) {
          emit({
            type: "noticeRaised",
            agentId: event.payload.agentId,
            tone: "info",
            message: { key: "notice.suggestion", params: { name: this.name(event.payload.agentId), content: event.payload.content } },
          });
        }
        return;
      case "agent.delegated": {
        const task = this.tasks.get(event.payload.taskId);
        if (!task) return;
        if (!task.parentAgent) task.parentAgent = event.payload.from;
        this.flush(task, at);
        return;
      }
      case "agent.asked":
      case "agent.consulted": {
        const { from, to, question } = event.payload;
        const consult = event.type === "agent.consulted";
        const taskId = event.payload.taskId && this.tasks.has(event.payload.taskId) ? event.payload.taskId : this.current.get(from);
        const task = taskId ? this.tasks.get(taskId) : undefined;
        if (task && taskId) {
          this.flush(task, at);
          task.query = { to, consult, exchangeId: event.payload.exchangeId ?? null };
          if (event.payload.exchangeId) this.exchanges.set(event.payload.exchangeId, taskId);
        }
        emit(consult ? { type: "consulted", from, to, phase: "ask", text: question } : { type: "questionAsked", from, to, text: question });
        return;
      }
      case "task.started": {
        const { agentId, taskId, parentTask, provider, unit, budget } = event.payload;
        const waiting = this.expected.get(agentId) ?? 0;
        if (waiting > 0) this.expected.set(agentId, waiting - 1);
        this.tasks.set(taskId, {
          agentId,
          parentTask,
          parentAgent: parentTask ? (this.tasks.get(parentTask)?.agentId ?? this.accounts.get(parentTask)?.agentId ?? null) : null,
          query: null,
          pendingUser: null,
          streamed: "",
          userSend: live && waiting > 0,
          replied: false,
        });
        this.current.set(agentId, taskId);
        this.accounts.set(taskId, {
          agentId,
          taskId,
          parentTask,
          provider,
          unit,
          budget,
          spent: unit ? 0 : null,
          reserved: 0,
          remaining: budget,
          closed: false,
          level: "normal",
          spending: [],
        });
        this.turns(agentId).add(taskId);
        this.pushTurn(agentId, at);
        this.pushSpend(agentId, at);
        if (live && parentTask) this.queueRefresh();
        return;
      }
      case "task.completed": {
        const task = this.tasks.get(event.payload.taskId);
        if (!task) return;
        this.flush(task, at);
        const answer = event.payload.answer.trim();
        task.query = null;
        this.closeTurn(task.agentId, event.payload.taskId, at);
        if (task.parentAgent && answer) {
          emit({ type: "resultReturned", from: task.agentId, to: task.parentAgent, text: answer });
        } else if (!task.replied && answer) {
          emit({ type: "messageSent", from: { kind: "agent", id: task.agentId }, to: { kind: "user" }, text: answer, attachments: [] });
        }
        if (live) void this.refreshContext(task.agentId);
        return;
      }
      case "task.stopped": {
        const task = this.tasks.get(event.payload.taskId);
        if (task) this.flush(task, at);
        const agentId = event.payload.agentId;
        const actor = event.payload.actor;
        const legacy = live && (this.stopping.has(agentId) || Date.now() - this.stoppingAll < 10_000);
        this.stopping.delete(agentId);
        this.closeTurn(agentId, event.payload.taskId, at);
        const cause = actor
          ? actor === "user"
            ? "stoppedByYou"
            : actor === "parent"
              ? "stoppedByParent"
              : "stoppedBySystem"
          : legacy
            ? "stoppedByYou"
            : "stopped";
        emit({ type: "stateChanged", agentId, state: "idle", activity: null, cause });
        return;
      }
      case "task.failed": {
        const task = this.tasks.get(event.payload.taskId);
        if (task) this.flush(task, at);
        this.closeTurn(event.payload.agentId, event.payload.taskId, at);
        if (live) emit({ type: "noticeRaised", agentId: event.payload.agentId, tone: "error", message: ModelDirectory.notice(event.payload.notice) });
        return;
      }
      case "tool.started": {
        const task = this.tasks.get(event.payload.taskId);
        if (!task || !this.mirror.state.agents[task.agentId]) return;
        this.flush(task, at);
        emit({
          type: "stateChanged",
          agentId: task.agentId,
          state: "usingTool",
          activity: { key: "activity.tool", params: { tool: event.payload.tool } },
          cause: "agent",
        });
        return;
      }
      case "approval.requested":
        emit({ type: "approvalRequested", approval: this.toApproval(event.payload, at) });
        return;
      case "approval.resolved": {
        const mine = this.answered.delete(event.payload.id);
        const decision = event.payload.decision ?? (event.payload.allowed ? "approved" : mine ? "denied" : "expired");
        const actor = event.payload.actor ?? (mine ? "user" : undefined);
        emit({ type: "approvalResolved", approvalId: event.payload.id, decision, ...(actor ? { actor } : {}) });
        return;
      }
      case "usage.recorded":
      case "usage.window":
      case "usage.granted":
        if (live) this.queueRefresh();
        return;
      case "usage.closed": {
        const account = this.accounts.get(event.payload.taskId);
        if (account) this.accounts.set(event.payload.taskId, { ...account, closed: true });
        this.closeTurn(event.payload.agentId, event.payload.taskId, at);
        this.pushSpend(event.payload.agentId, at);
        if (live) this.queueRefresh();
        return;
      }
      case "usage.limits":
        this.limits = event.payload;
        noteNewer(this.connection.revisions, "limits", event.payload.revision);
        this.publishUsage(at);
        return;
      case "usage.confirmed":
        this.paused = false;
        this.publishUsage(at);
        return;
      case "usage.state":
        this.paused = event.payload.paused;
        this.publishUsage(at);
        return;
      case "usage.warning":
      case "usage.paused":
        if (event.type === "usage.paused") {
          this.paused = true;
          this.publishUsage(at);
        }
        if (live) {
          emit({ type: "noticeRaised", agentId: null, tone: "warning", message: this.usageNotice(event.type === "usage.paused" ? "limit" : "warning", event.payload.meter) });
          this.queueRefresh();
        }
        return;
      case "context.compacted":
        if (live) {
          emit({ type: "noticeRaised", agentId: event.payload.agentId, tone: "info", message: { key: "notice.compacted", params: { name: this.name(event.payload.agentId) } } });
        }
        return;
      case "workspace.changed": {
        if (!live) return;
        const { state, agentId, branch } = event.payload;
        if (state === "pending") {
          emit({ type: "noticeRaised", agentId, tone: "info", message: { key: "notice.worktreePending", params: { name: this.name(agentId), branch } } });
        } else if (state === "merged") {
          emit({ type: "noticeRaised", agentId, tone: "info", message: { key: "notice.worktreeMerged", params: { name: this.name(agentId), branch } } });
        }
        return;
      }
      case "checkpoint.restored":
        if (live) emit({ type: "noticeRaised", agentId: null, tone: "info", message: { key: "notice.checkpointRestored" } });
        return;
      default:
        return;
    }
  }

  private message(
    payload: {
      agentId: AgentId;
      taskId: string;
      role: "user" | "assistant" | "tool";
      content: string;
      exchangeId?: string | undefined;
      attachments?: readonly BackendAttachment[] | undefined;
      notice?: Parameters<typeof ModelDirectory.notice>[0] | undefined;
    },
    at: number,
    live: boolean,
  ): void {
    if (payload.role === "tool") return;
    const asker = payload.exchangeId ? this.exchanges.get(payload.exchangeId) : undefined;
    const task = this.tasks.get(asker ?? payload.taskId);
    if (!task) return;
    const content = payload.content.trim();
    const attachments = (payload.attachments ?? []).map((item) => this.toAttachment(item));
    if (!content && attachments.length === 0) return;
    if (task.agentId !== payload.agentId) {
      const query = task.query;
      if (!query || payload.role !== "assistant" || payload.agentId !== query.to) return;
      if (query.exchangeId && payload.exchangeId && query.exchangeId !== payload.exchangeId) return;
      task.query = null;
      if (query.exchangeId) this.exchanges.delete(query.exchangeId);
      this.emit(
        query.consult
          ? { type: "consulted", from: query.to, to: task.agentId, phase: "answer", text: content }
          : { type: "messageSent", from: { kind: "agent", id: query.to }, to: { kind: "agent", id: task.agentId }, text: content, attachments: [] },
        at,
      );
      return;
    }
    if (payload.role === "user" && payload.notice?.key === "agent.resumed") {
      this.flush(task, at);
      if (live) this.emit({ type: "noticeRaised", agentId: payload.agentId, tone: "info", message: ModelDirectory.notice(payload.notice) }, at);
      return;
    }
    if (payload.role === "user") {
      this.flush(task, at);
      if (task.userSend) {
        this.emit({ type: "messageSent", from: { kind: "user" }, to: { kind: "agent", id: task.agentId }, text: content, attachments }, at);
      } else {
        task.pendingUser = content;
      }
      return;
    }
    if (task.query || task.parentAgent) return;
    this.flush(task, at);
    task.replied = true;
    task.streamed = "";
    this.emit({ type: "messageSent", from: { kind: "agent", id: task.agentId }, to: { kind: "user" }, text: content, attachments: [] }, at);
  }

  private flush(task: TaskInfo, at: number): void {
    const text = task.pendingUser;
    if (!text) return;
    task.pendingUser = null;
    if (task.parentAgent) {
      this.emit({ type: "taskSent", from: task.parentAgent, to: task.agentId, text }, at);
    } else {
      this.emit({ type: "messageSent", from: { kind: "user" }, to: { kind: "agent", id: task.agentId }, text, attachments: [] }, at);
    }
  }

  private task(agentId: AgentId): TaskInfo | undefined {
    const id = this.current.get(agentId);
    return id ? this.tasks.get(id) : undefined;
  }

  private usageNotice(kind: "warning" | "limit", meter: UsageMeter): LocalizedText {
    const digits = meter.unit === "usd" ? 100 : 10;
    const used = Math.round(meter.used * digits) / digits;
    const limit = Math.round(meter.limit * digits) / digits;
    if (meter.unit === "usd") return { key: `notice.usage.${kind}Money`, params: { used, limit } };
    const name = meter.provider ? ModelDirectory.displayName(meter.provider) : "";
    return { key: `notice.usage.${kind}Plan`, params: { name, window: planWindowLabel({ id: meter.window, minutes: this.windowMinutes(meter.provider, meter.window) }), used, limit } };
  }

  private windowMinutes(provider: string | null, window: string): number | null {
    const entry = this.providerUsage.find((candidate) => candidate.provider === provider);
    return entry?.windows.find((candidate) => candidate.id === window)?.minutes ?? null;
  }

  private pushSpend(agentId: AgentId, at = Date.now()): void {
    const agent = this.mirror.state.agents[agentId];
    if (!agent) return;
    const spend = this.spendOf(agentId);
    if (ProtocolWorkspaceSource.sameSpend(agent.spend, spend)) return;
    this.emit({ type: "spendChanged", agentId, spend, contextUsage: agent.contextUsage }, at);
  }

  private spendOf(agentId: AgentId): AgentSpend {
    const taskId = this.current.get(agentId);
    const account = taskId ? this.accounts.get(taskId) : undefined;
    const rows = this.spending.get(agentId) ?? account?.spending ?? [];
    const money = rows.filter((row) => row.usd !== null);
    const points = rows.flatMap((row) => Object.values(row.percent));
    return {
      ...NO_SPEND,
      unit: account?.unit ?? null,
      budget: account?.budget ?? null,
      spent: account?.spent ?? null,
      remaining: account?.remaining ?? null,
      closed: account?.closed ?? false,
      level: account?.level ?? "normal",
      usd: money.length > 0 ? money.reduce((sum, row) => sum + (row.usd ?? 0), 0) : null,
      percent: points.length > 0 ? Math.max(...points) : null,
      estimated: rows.some((row) => row.estimated),
      turns: rows.reduce((sum, row) => sum + row.turns, 0),
      milliseconds: rows.reduce((sum, row) => sum + row.milliseconds, 0),
    };
  }

  private static sameSpend(a: AgentSpend, b: AgentSpend): boolean {
    return (Object.keys(b) as (keyof AgentSpend)[]).every((key) => a[key] === b[key]);
  }

  private async refreshContext(agentId: AgentId): Promise<void> {
    try {
      const status = await this.connection.call("context.status", { agentId });
      noteNewer(this.connection.revisions, `context:${agentId}`, status.revision);
      const agent = this.mirror.state.agents[agentId];
      if (!agent) return;
      const usage = status.window > 0 ? Math.min(1, status.tokens / status.window) : 0;
      if (Math.abs(usage - agent.contextUsage) < 0.001) return;
      this.emit({ type: "spendChanged", agentId, spend: agent.spend, contextUsage: usage });
    } catch {
      return;
    }
  }

  private toAgent(agent: BackendAgent, previous: Agent | undefined, at: number): Agent {
    const option = this.directory.option(agent.provider, agent.model);
    if (!previous) this.created += 1;
    noteNewer(this.connection.revisions, `agent:${agent.id}`, agent.revision);
    const profile = agent.profile?.name ?? this.names.get(agent.id)?.name;
    if (!profile && !previous && !this.autoNamed.has(agent.id)) this.autoNamed.set(agent.id, { origin: agent.kind, index: this.created });
    const auto = this.autoNamed.get(agent.id);
    const name = profile ?? previous?.name ?? this.label(auto?.origin ?? agent.kind, auto?.index ?? this.created);
    return {
      id: agent.id,
      name,
      parentId: agent.parent,
      origin: agent.kind,
      model: option.model,
      harness: option.harness,
      folder: agent.folder,
      state: backendState(agent.status),
      activity: previous?.activity ?? null,
      spend: previous?.spend ?? NO_SPEND,
      permissionMode: FROM_BACKEND_MODE[agent.mode],
      delegationDepth: agent.depth,
      contextUsage: previous?.contextUsage ?? 0,
      createdAt: previous?.createdAt ?? at,
      turnOpen: (this.open.get(agent.id)?.size ?? 0) > 0,
      ...(agent.needsModel ? { needsModel: true } : {}),
    };
  }

  private toApproval(approval: BackendApproval, at: number): ApprovalRequest {
    return {
      id: approval.id,
      agentId: approval.agentId,
      kind: approval.notice.key === "workspace.merge" ? "mergeWork" : ACTIONS[approval.action],
      subject: approval.target,
      reason: ModelDirectory.notice(approval.notice),
      folder: approval.cwd ?? null,
      network: approval.network,
      at,
    };
  }

  async loadApprovalHistory(agentId: AgentId, before: number | null, limit: number): Promise<readonly ResolvedApproval[]> {
    const entries = await this.connection.call("approvals.history", {
      agentId,
      limit,
      ...(before !== null ? { beforeSequence: before } : {}),
    });
    const mapped = entries.map((entry) => this.toResolved(entry));
    if (mapped.length > 0) this.emit({ type: "approvalHistoryLoaded", entries: mapped });
    return mapped;
  }

  private toResolved(entry: BackendResolvedApproval): ResolvedApproval {
    return {
      id: entry.id,
      agentId: entry.agentId,
      kind: entry.kind,
      subject: entry.subject,
      decision: entry.decision,
      ...(entry.actor ? { actor: entry.actor } : {}),
      requestedAt: Date.parse(entry.requestedAt),
      resolvedAt: Date.parse(entry.resolvedAt),
      sequence: entry.sequence,
    };
  }

  private touch(event: BackendEvent): void {
    const payload = event.payload as Record<string, unknown>;
    for (const field of ["id", "agentId"]) {
      const value = payload[field];
      if (typeof value === "string") this.touched.add(value);
    }
    if (typeof payload.from === "string" && typeof payload.to === "string") {
      this.touched.add(ProtocolWorkspaceSource.pair(payload.from, payload.to));
    }
  }

  private name(agentId: AgentId): string {
    return this.mirror.state.agents[agentId]?.name ?? agentId;
  }
}

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
