import type {
  Agent as BackendAgent,
  Approval as BackendApproval,
  BackendEvent,
  CreditSettings,
  ResolvedApproval as BackendResolvedApproval,
} from "@endash/protocol";
import { AgentGraph } from "../../state/AgentGraph";
import { WorkspaceStore } from "../../state/WorkspaceStore";
import {
  WorkspaceCommandError,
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
  CreditLimit,
  CreditPreset,
  CreditWindow,
  PermissionMode,
  ResolvedApproval,
  WorkspaceSnapshot,
} from "../types";
import type { BackendConnection, BackendEventEnvelope } from "./BackendConnection";
import { ModelDirectory } from "./ModelDirectory";
import { NameBook } from "./NameBook";

type Draft = WorkspaceEventDraft;

interface TaskInfo {
  readonly agentId: AgentId;
  readonly parentTask: string | null;
  parentAgent: AgentId | null;
  query: { readonly to: AgentId; readonly consult: boolean } | null;
  pendingUser: string | null;
  readonly userSend: boolean;
  replied: boolean;
}

interface Balance {
  readonly agentId: AgentId;
  readonly parentTask: string | null;
  granted: number;
  spent: number;
  remaining: number;
  closed: boolean;
}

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

const WINDOWS: Readonly<Record<"day" | "month" | "session", CreditWindow>> = {
  day: "day",
  month: "month",
  session: "sinceStart",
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
  private readonly balances = new Map<string, Balance>();
  private readonly open = new Map<AgentId, Set<string>>();
  private readonly answered = new Set<string>();
  private readonly stopping = new Set<AgentId>();
  private readonly touched = new Set<string>();
  private readonly autoNamed = new Map<AgentId, { readonly origin: AgentOrigin; readonly index: number }>();
  private held: Draft[] | null = null;
  private boundary: ReturnType<typeof setTimeout> | null = null;
  private stoppingAll = 0;
  readonly supportsAttachments = false;
  private readonly names: NameBook;
  private readonly label: AgentLabeler;
  private readonly detach: Unsubscribe;
  private pending: BackendEventEnvelope[] | null = [];
  private sequence = 0;
  private created = 0;
  private presets: readonly CreditPreset[] = [
    { id: "small", credits: 50 },
    { id: "medium", credits: 200 },
    { id: "large", credits: 1000 },
  ];
  private limit: CreditLimit = { used: 0, limit: null, window: "day" };

  constructor(
    private readonly connection: BackendConnection,
    private readonly directory: ModelDirectory,
    options: ProtocolWorkspaceOptions = {},
  ) {
    this.names = options.names ?? new NameBook();
    this.label = options.label ?? defaultLabel;
    const detachEvents = connection.listen((envelope) => this.receive(envelope));
    const detachFaults = connection.onFault(() => {
      if (!this.pending) void this.reconcile().catch(() => {});
    });
    this.detach = () => {
      detachEvents();
      detachFaults();
    };
  }

  async loadSnapshot(): Promise<WorkspaceSnapshot> {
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
      creditLimit: this.limit,
      models: this.directory.options(),
      creditPresets: this.presets,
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
    if (!message) return;
    this.expected.set(input.to, (this.expected.get(input.to) ?? 0) + 1);
    try {
      await this.connection.call("agents.send", {
        agentId: input.to,
        message,
        preset: this.names.get(input.to)?.preset ?? "medium",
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
    const agent = await this.connection.call("agents.create", {
      parent: input.parentId,
      provider: selection.provider,
      model: selection.model,
      ...(input.folder ? { folder: input.folder } : {}),
    });
    const mirrored = this.mirror.state.agents[agent.id];
    const profile = { name: name || mirrored?.name || this.label("canvas", this.created + 1), preset: input.creditPresetId };
    this.names.set(agent.id, profile);
    this.autoNamed.delete(agent.id);
    if (mirrored && mirrored.name !== profile.name) this.emit({ type: "agentUpdated", agent: { ...mirrored, name: profile.name } });
    return agent.id;
  }

  async connect(input: ConnectInput): Promise<void> {
    await this.connection.call("agents.connect", { from: input.from, to: input.to });
  }

  async grantCredits(agentId: AgentId, credits: number): Promise<void> {
    const taskId = this.current.get(agentId);
    const balance = taskId ? this.balances.get(taskId) : undefined;
    if (!taskId || !balance || balance.closed) throw new WorkspaceCommandError({ key: "core.commandError.noOpenTask" });
    const updated = await this.connection.call("credits.grant", { taskId, credits });
    balance.granted = updated.granted;
    balance.remaining = updated.remaining;
    balance.spent = updated.spent;
    this.pushCredit(agentId);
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
    const agents = this.mirror.state.agents;
    const order: AgentId[] = [];
    const visit = (id: AgentId) => {
      for (const child of Object.values(agents)) if (child.parentId === id) visit(child.id);
      order.push(id);
    };
    visit(agentId);
    const busy = order.map((id) => agents[id]).find((agent) => agent && AgentGraph.isBusy(agent));
    if (busy) throw new WorkspaceCommandError({ key: "core.commandError.branchBusy", params: { name: busy.name } });
    let deleted = 0;
    for (const id of order) {
      try {
        await this.connection.call("agents.delete", { agentId: id });
      } catch (error) {
        if (deleted === 0) throw error;
        throw new WorkspaceCommandError({ key: "core.commandError.deletePartial", params: { count: deleted, total: order.length } });
      }
      deleted += 1;
      this.names.forget(id);
      this.autoNamed.delete(id);
    }
  }

  async reconcile(): Promise<void> {
    const knownAgents = new Set(Object.keys(this.mirror.state.agents));
    const knownLinks = new Set(this.mirror.state.links.map((link) => ProtocolWorkspaceSource.pair(link.from, link.to)));
    const knownApprovals = new Set(this.mirror.state.approvals.map((approval) => approval.id));
    this.touched.clear();
    const snapshot = await this.connection.call("workspace.snapshot", {});
    const graph = snapshot;
    const approvals = snapshot.approvals;
    const credits = snapshot.credits;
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
        next.delegationDepth !== existing.delegationDepth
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
    this.applySettings(credits.settings);
    this.emit({ type: "creditPresetsChanged", presets: this.presets });
    this.limit = { ...this.limit, used: credits.spent };
    this.emit({ type: "creditLimitChanged", creditLimit: this.limit });
    this.balances.clear();
    this.open.clear();
    for (const balance of credits.balances) {
      this.balances.set(balance.taskId, {
        agentId: balance.agentId,
        parentTask: balance.parentTask,
        granted: balance.granted,
        spent: balance.spent,
        remaining: balance.remaining,
        closed: balance.closed,
      });
      this.current.set(balance.agentId, balance.taskId);
      if (!balance.closed) this.turns(balance.agentId).add(balance.taskId);
    }
    for (const agent of Object.values(this.mirror.state.agents)) {
      this.pushTurn(agent.id);
      this.pushCredit(agent.id);
    }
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
    this.open.get(agentId)?.delete(taskId);
    this.pushTurn(agentId, at);
  }

  private scheduleBoundary(): void {
    if (this.boundary) clearTimeout(this.boundary);
    this.boundary = null;
    if (this.limit.window === "sinceStart") return;
    const now = new Date();
    const next =
      this.limit.window === "day"
        ? new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
        : new Date(now.getFullYear(), now.getMonth() + 1, 1);
    const delay = Math.min(next.getTime() - now.getTime() + 1000, 2_147_000_000);
    this.boundary = setTimeout(() => void this.refreshCredits(), delay);
  }

  private async refreshCredits(): Promise<void> {
    try {
      const credits = await this.connection.call("credits.status", {});
      this.applySettings(credits.settings);
      this.limit = { ...this.limit, used: credits.spent };
      this.emit({ type: "creditLimitChanged", creditLimit: this.limit });
    } catch {
      return;
    } finally {
      this.scheduleBoundary();
    }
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
        this.message(event.payload, at);
        return;
      case "agent.delta": {
        const task = this.tasks.get(event.payload.taskId);
        if (task) this.flush(task, at);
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
        const task = this.task(from);
        if (task) {
          this.flush(task, at);
          task.query = { to, consult };
        }
        emit(consult ? { type: "consulted", from, to, phase: "ask", text: question } : { type: "questionAsked", from, to, text: question });
        return;
      }
      case "task.started": {
        const { agentId, taskId, parentTask, granted } = event.payload;
        const waiting = this.expected.get(agentId) ?? 0;
        if (waiting > 0) this.expected.set(agentId, waiting - 1);
        this.tasks.set(taskId, {
          agentId,
          parentTask,
          parentAgent: parentTask ? (this.tasks.get(parentTask)?.agentId ?? this.balances.get(parentTask)?.agentId ?? null) : null,
          query: null,
          pendingUser: null,
          userSend: live && waiting > 0,
          replied: false,
        });
        this.current.set(agentId, taskId);
        this.balances.set(taskId, { agentId, parentTask, granted, spent: 0, remaining: granted, closed: false });
        const parent = parentTask ? this.balances.get(parentTask) : undefined;
        if (parent) {
          parent.remaining -= granted;
          this.pushCredit(parent.agentId, at);
        }
        this.turns(agentId).add(taskId);
        this.pushTurn(agentId, at);
        this.pushCredit(agentId, at);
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
        const byYou = live && (this.stopping.has(agentId) || Date.now() - this.stoppingAll < 10_000);
        this.stopping.delete(agentId);
        this.closeTurn(agentId, event.payload.taskId, at);
        emit({ type: "stateChanged", agentId, state: "idle", activity: null, cause: byYou ? "stoppedByYou" : "agent" });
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
        emit({ type: "approvalResolved", approvalId: event.payload.id, decision });
        return;
      }
      case "credits.settings":
        this.applySettings(event.payload);
        emit({ type: "creditPresetsChanged", presets: this.presets });
        emit({ type: "creditLimitChanged", creditLimit: this.limit });
        if (live) void this.refreshCredits();
        return;
      case "credits.charged": {
        const balance = this.balances.get(event.payload.taskId);
        if (balance) {
          balance.spent += event.payload.credits;
          balance.remaining -= event.payload.credits;
          this.pushCredit(balance.agentId, at);
        }
        this.limit = { ...this.limit, used: this.limit.used + event.payload.credits };
        emit({ type: "creditLimitChanged", creditLimit: this.limit });
        return;
      }
      case "credits.granted": {
        const balance = this.balances.get(event.payload.taskId);
        if (balance) {
          balance.granted += event.payload.credits;
          balance.remaining += event.payload.credits;
          this.pushCredit(balance.agentId, at);
        }
        const parent = event.payload.parentTask ? this.balances.get(event.payload.parentTask) : undefined;
        if (parent) {
          parent.remaining -= event.payload.credits;
          this.pushCredit(parent.agentId, at);
        }
        return;
      }
      case "credits.embedding":
        this.limit = { ...this.limit, used: this.limit.used + event.payload.credits };
        emit({ type: "creditLimitChanged", creditLimit: this.limit });
        return;
      case "credits.returned": {
        const balance = this.balances.get(event.payload.taskId);
        if (!balance) return;
        const parent = balance.parentTask ? this.balances.get(balance.parentTask) : undefined;
        if (parent) {
          parent.remaining += balance.remaining;
          parent.spent += balance.spent;
          this.pushCredit(parent.agentId, at);
        }
        balance.remaining = 0;
        balance.closed = true;
        this.closeTurn(balance.agentId, event.payload.taskId, at);
        this.pushCredit(balance.agentId, at);
        return;
      }
      case "credits.warning":
      case "credits.paused":
        if (live) emit({ type: "noticeRaised", agentId: null, tone: "warning", message: ModelDirectory.notice(event.payload.notice) });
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

  private message(payload: { agentId: AgentId; taskId: string; role: "user" | "assistant" | "tool"; content: string }, at: number): void {
    if (payload.role === "tool") return;
    const task = this.tasks.get(payload.taskId);
    if (!task) return;
    const content = payload.content.trim();
    if (!content) return;
    if (task.agentId !== payload.agentId) {
      const query = task.query;
      if (!query || payload.role !== "assistant" || payload.agentId !== query.to) return;
      task.query = null;
      this.emit(
        query.consult
          ? { type: "consulted", from: query.to, to: task.agentId, phase: "answer", text: content }
          : { type: "messageSent", from: { kind: "agent", id: query.to }, to: { kind: "agent", id: task.agentId }, text: content, attachments: [] },
        at,
      );
      return;
    }
    if (payload.role === "user") {
      this.flush(task, at);
      if (task.userSend) {
        this.emit({ type: "messageSent", from: { kind: "user" }, to: { kind: "agent", id: task.agentId }, text: content, attachments: [] }, at);
      } else {
        task.pendingUser = content;
      }
      return;
    }
    if (task.query || task.parentAgent) return;
    this.flush(task, at);
    task.replied = true;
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

  private pushCredit(agentId: AgentId, at = Date.now()): void {
    const agent = this.mirror.state.agents[agentId];
    const taskId = this.current.get(agentId);
    const balance = taskId ? this.balances.get(taskId) : undefined;
    if (!agent || !balance) return;
    this.emit(
      {
        type: "creditChanged",
        agentId,
        credit: { granted: balance.granted, remaining: balance.remaining, spent: balance.spent, closed: balance.closed },
        contextUsage: agent.contextUsage,
      },
      at,
    );
  }

  private async refreshContext(agentId: AgentId): Promise<void> {
    try {
      const status = await this.connection.call("context.status", { agentId });
      const agent = this.mirror.state.agents[agentId];
      if (!agent) return;
      const usage = status.window > 0 ? Math.min(1, status.tokens / status.window) : 0;
      if (Math.abs(usage - agent.contextUsage) < 0.001) return;
      this.emit({ type: "creditChanged", agentId, credit: agent.credit, contextUsage: usage });
    } catch {
      return;
    }
  }

  private applySettings(settings: CreditSettings): void {
    this.presets = [
      { id: "small", credits: settings.presets.small },
      { id: "medium", credits: settings.presets.medium },
      { id: "large", credits: settings.presets.large },
    ];
    this.limit = settings.limit
      ? { used: this.limit.used, limit: settings.limit.credits, window: WINDOWS[settings.limit.window] }
      : { used: this.limit.used, limit: null, window: this.limit.window };
  }

  private toAgent(agent: BackendAgent, previous: Agent | undefined, at: number): Agent {
    const option = this.directory.option(agent.provider, agent.model);
    if (!previous) this.created += 1;
    const profile = this.names.get(agent.id)?.name;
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
      credit: previous?.credit ?? { granted: 0, remaining: 0 },
      permissionMode: FROM_BACKEND_MODE[agent.mode],
      delegationDepth: agent.depth,
      contextUsage: previous?.contextUsage ?? 0,
      createdAt: previous?.createdAt ?? at,
      turnOpen: (this.open.get(agent.id)?.size ?? 0) > 0,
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
