import type { Agent as BackendAgent, Approval as BackendApproval, BackendEvent, CreditSettings } from "@endash/protocol";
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
  WorkspaceSnapshot,
} from "../types";
import type { BackendConnection, BackendEventEnvelope } from "./BackendConnection";
import { ModelDirectory } from "./ModelDirectory";
import { NameBook } from "./NameBook";

type Draft = WorkspaceEventDraft;

interface TaskInfo {
  readonly agentId: AgentId;
  parentAgent: AgentId | null;
  query: { readonly to: AgentId; readonly consult: boolean } | null;
  pendingUser: string | null;
  readonly userSend: boolean;
  replied: boolean;
}

interface Balance {
  readonly agentId: AgentId;
  readonly granted: number;
  spent: number;
}

export type AgentLabeler = (origin: AgentOrigin, index: number) => string;

export interface ProtocolWorkspaceOptions {
  readonly names?: NameBook;
  readonly label?: AgentLabeler;
}

const MODES: Readonly<Record<BackendAgent["mode"], PermissionMode>> = {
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
    this.detach = connection.listen((envelope) => this.receive(envelope));
  }

  async loadSnapshot(): Promise<WorkspaceSnapshot> {
    await this.connection.open();
    await this.directory.load();
    await this.connection.caughtUp();
    const pending = this.pending ?? [];
    this.pending = null;
    for (const envelope of pending) this.handle(envelope.event, false);
    await this.reconcile();
    const snapshot = this.mirror.toSnapshot();
    const main = this.mirror.state.mainAgentId ? this.mirror.state.agents[this.mirror.state.mainAgentId] : undefined;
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
  }

  async sendMessage(input: SendMessageInput): Promise<void> {
    const paths = input.attachments.map((attachment) => attachment.path ?? attachment.name).filter(Boolean);
    const message = paths.length > 0 ? [input.text, "", ...paths].join("\n").trim() : input.text;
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
    const profile = { name: input.name.trim() || this.label("canvas", this.created + 1), preset: input.creditPresetId };
    this.names.expect(input.parentId, profile);
    try {
      const agent = await this.connection.call("agents.create", {
        parent: input.parentId,
        provider: selection.provider,
        model: selection.model,
        ...(input.folder ? { folder: input.folder } : {}),
      });
      if (!this.names.get(agent.id)) {
        this.names.cancel(input.parentId, profile);
        this.names.set(agent.id, profile);
      }
      const mirrored = this.mirror.state.agents[agent.id];
      if (mirrored && mirrored.name !== profile.name) this.emit({ type: "agentUpdated", agent: { ...mirrored, name: profile.name } });
      return agent.id;
    } catch (error) {
      this.names.cancel(input.parentId, profile);
      throw error;
    }
  }

  async connect(input: ConnectInput): Promise<void> {
    await this.connection.call("agents.connect", { from: input.from, to: input.to });
  }

  async approve(approvalId: string): Promise<void> {
    await this.connection.call("approvals.resolve", { id: approvalId, allowed: true });
  }

  async deny(approvalId: string): Promise<void> {
    await this.connection.call("approvals.resolve", { id: approvalId, allowed: false });
  }

  async stop(agentId: AgentId): Promise<void> {
    await this.connection.call("agents.stop", { agentId });
  }

  async stopAll(): Promise<void> {
    await this.connection.call("agents.stopAll", {});
  }

  async deleteAgent(agentId: AgentId): Promise<void> {
    const order: AgentId[] = [];
    const visit = (id: AgentId) => {
      for (const child of Object.values(this.mirror.state.agents)) if (child.parentId === id) visit(child.id);
      order.push(id);
    };
    visit(agentId);
    for (const id of order) {
      await this.connection.call("agents.delete", { agentId: id });
      this.names.forget(id);
    }
  }

  async reconcile(): Promise<void> {
    const [graph, approvals, credits] = await Promise.all([
      this.connection.call("agents.list", {}),
      this.connection.call("approvals.list", {}),
      this.connection.call("credits.status", {}),
    ]);
    const listed = new Set(graph.agents.map((agent) => agent.id));
    const gone = Object.keys(this.mirror.state.agents).filter((id) => !listed.has(id));
    if (gone.length > 0) this.emit({ type: "agentDeleted", agentIds: gone });
    const now = Date.now();
    for (const agent of graph.agents) {
      const existing = this.mirror.state.agents[agent.id];
      if (!existing) {
        this.emit({ type: "agentCreated", agent: this.toAgent(agent, undefined, now), by: { kind: "user" } });
        continue;
      }
      const state = backendState(agent.status);
      if (existing.state !== state) this.emit({ type: "stateChanged", agentId: agent.id, state, activity: null, cause: "agent" });
    }
    for (const link of graph.links) {
      const known = this.mirror.state.links.some(
        (candidate) => (candidate.from === link.from && candidate.to === link.to) || (candidate.from === link.to && candidate.to === link.from),
      );
      if (!known) this.emit({ type: "linkCreated", link: { id: `link:${link.from}:${link.to}`, ...link } });
    }
    const open = new Set(approvals.map((approval) => approval.id));
    for (const approval of this.mirror.state.approvals) {
      if (!open.has(approval.id)) this.emit({ type: "approvalResolved", approvalId: approval.id, decision: "expired" });
    }
    for (const approval of approvals) {
      if (!this.mirror.state.approvals.some((candidate) => candidate.id === approval.id)) {
        this.emit({ type: "approvalRequested", approval: this.toApproval(approval, now) });
      }
    }
    this.applySettings(credits.settings);
    this.limit = { ...this.limit, used: credits.spent };
    this.emit({ type: "creditLimitChanged", creditLimit: this.limit });
    for (const balance of credits.balances) {
      if (balance.closed && this.current.get(balance.agentId) !== balance.taskId) continue;
      this.balances.set(balance.taskId, { agentId: balance.agentId, granted: balance.granted, spent: balance.spent });
      this.current.set(balance.agentId, balance.taskId);
    }
    for (const agent of Object.values(this.mirror.state.agents)) this.pushCredit(agent.id);
    await Promise.all(graph.agents.map((agent) => this.refreshContext(agent.id)));
  }

  private receive(envelope: BackendEventEnvelope): void {
    if (this.pending) {
      this.pending.push(envelope);
      return;
    }
    this.handle(envelope.event, envelope.live);
  }

  private emit(draft: Draft, at = Date.now()): void {
    this.sequence += 1;
    const event = { ...draft, sequence: this.sequence, at } as WorkspaceEvent;
    this.mirror.apply(event);
    for (const listener of this.listeners) listener(event);
  }

  private handle(event: BackendEvent, live: boolean): void {
    const at = Date.parse(event.timestamp) || Date.now();
    const emit = (draft: Draft) => this.emit(draft, at);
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
        if (event.payload.kind === "canvas" && event.payload.parent) this.names.claim(event.payload.parent, event.payload.id);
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
      case "agent.connected":
        emit({ type: "linkCreated", link: { id: `link:${event.payload.from}:${event.payload.to}`, from: event.payload.from, to: event.payload.to } });
        return;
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
          task.query = { to, consult };
          task.pendingUser = null;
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
          parentAgent: parentTask ? (this.tasks.get(parentTask)?.agentId ?? null) : null,
          query: null,
          pendingUser: null,
          userSend: live && waiting > 0,
          replied: false,
        });
        this.current.set(agentId, taskId);
        this.balances.set(taskId, { agentId, granted, spent: 0 });
        this.pushCredit(agentId, at);
        return;
      }
      case "task.completed": {
        const task = this.tasks.get(event.payload.taskId);
        if (!task) return;
        this.flush(task, at);
        const answer = event.payload.answer.trim();
        if (task.query && answer) {
          emit(
            task.query.consult
              ? { type: "consulted", from: task.query.to, to: task.agentId, phase: "answer", text: answer }
              : { type: "messageSent", from: { kind: "agent", id: task.query.to }, to: { kind: "agent", id: task.agentId }, text: answer, attachments: [] },
          );
        } else if (task.parentAgent && answer) {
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
        emit({ type: "stateChanged", agentId: event.payload.agentId, state: "idle", activity: null, cause: "stoppedByYou" });
        return;
      }
      case "task.failed": {
        const task = this.tasks.get(event.payload.taskId);
        if (task) this.flush(task, at);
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
      case "approval.resolved":
        emit({ type: "approvalResolved", approvalId: event.payload.id, decision: event.payload.allowed ? "approved" : "denied" });
        return;
      case "credits.settings":
        this.applySettings(event.payload);
        emit({ type: "creditLimitChanged", creditLimit: this.limit });
        return;
      case "credits.charged": {
        const balance = this.balances.get(event.payload.taskId);
        if (balance) {
          balance.spent += event.payload.credits;
          this.pushCredit(balance.agentId, at);
        }
        this.limit = { ...this.limit, used: this.limit.used + event.payload.credits };
        emit({ type: "creditLimitChanged", creditLimit: this.limit });
        return;
      }
      case "credits.returned": {
        const balance = this.balances.get(event.payload.taskId);
        if (!balance) return;
        balance.spent -= event.payload.credits;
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
    if (!task || task.agentId !== payload.agentId) return;
    const content = payload.content.trim();
    if (!content) return;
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
        credit: { granted: balance.granted, remaining: Math.max(0, balance.granted - balance.spent) },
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
    const name = this.names.get(agent.id)?.name ?? previous?.name ?? this.label(agent.kind, this.created);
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
      permissionMode: MODES[agent.mode],
      delegationDepth: agent.depth,
      contextUsage: previous?.contextUsage ?? 0,
      createdAt: previous?.createdAt ?? at,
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
      at,
    };
  }

  private name(agentId: AgentId): string {
    return this.mirror.state.agents[agentId]?.name ?? agentId;
  }
}
