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
  AgentState,
  ApprovalKind,
  AgentSpend,
  BudgetUnit,
  UsageOverview,
  LocalizedText,
  ModelOption,
  PermissionMode,
  WorkspaceSnapshot,
} from "../types";
import { AgentGraph } from "../../state/AgentGraph";
import { WorkspaceStore } from "../../state/WorkspaceStore";
import { MockClock } from "./MockClock";
import {
  MOCK_CONSULT_ANSWERS,
  MOCK_CONSULTS,
  MOCK_PRESETS,
  MOCK_USAGE,
  MOCK_MODELS,
  MOCK_QUESTIONS,
  MOCK_RESULTS,
  MOCK_THINKING_ACTIVITIES,
  MOCK_TOOL_ACTIVITIES,
  say,
} from "./mockCatalog";

export interface MockWorkspaceOptions {
  readonly speed?: number;
  readonly ambient?: boolean;
  readonly latencyMs?: number;
  readonly random?: () => number;
  readonly resolveModel?: (modelId: string) => ModelOption | undefined;
}

interface AgentSpec {
  readonly id: AgentId;
  readonly name: string;
  readonly parentId: AgentId | null;
  readonly modelId: string;
  readonly folder: string | null;
  readonly budget: number | null;
  readonly spent: number;
  readonly state?: AgentState;
  readonly activity?: LocalizedText | null;
  readonly origin?: Agent["origin"];
  readonly contextUsage?: number;
}

const SPENDING_STATES: ReadonlySet<AgentState> = new Set<AgentState>([
  "thinking",
  "usingTool",
  "delegating",
  "finishing",
]);

const MAIN_ID = "one";

export class MockWorkspaceSource implements AgentWorkspaceSource {
  private readonly world = new WorkspaceStore();
  private readonly listeners = new Set<WorkspaceEventListener>();
  private readonly clock: MockClock;
  private readonly random: () => number;
  private readonly latencyMs: number;
  private readonly ambient: boolean;
  private readonly resolveModel: ((modelId: string) => ModelOption | undefined) | undefined;
  private readonly generations = new Map<AgentId, number>();
  private started = false;
  private disposed = false;
  private counter = 0;

  constructor(options: MockWorkspaceOptions = {}) {
    this.clock = new MockClock(options.speed ?? 1);
    this.random = options.random ?? Math.random;
    this.latencyMs = options.latencyMs ?? 140;
    this.ambient = options.ambient ?? true;
    this.resolveModel = options.resolveModel;
    this.seed();
  }

  async loadSnapshot(): Promise<WorkspaceSnapshot> {
    await this.delay(this.latencyMs);
    const snapshot = this.world.toSnapshot();
    this.start();
    return snapshot;
  }

  subscribe(listener: WorkspaceEventListener): Unsubscribe {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  dispose(): void {
    this.disposed = true;
    this.clock.dispose();
    this.listeners.clear();
  }

  async sendMessage(input: SendMessageInput): Promise<void> {
    await this.delay(this.latencyMs);
    const agent = this.agent(input.to);
    if (!agent) throw new WorkspaceCommandError(say("commandError.agentMissing"));
    this.emit({
      type: "messageSent",
      from: { kind: "user" },
      to: { kind: "agent", id: agent.id },
      text: input.text,
      attachments: input.attachments.map((draft) => ({
        id: this.nextId("attachment"),
        name: draft.name,
        kind: draft.kind,
        size: draft.size,
      })),
    });
    this.respondToMessage(agent.id, input.text);
  }

  async createAgent(input: CreateAgentInput): Promise<AgentId> {
    await this.delay(this.latencyMs);
    const parent = this.agent(input.parentId);
    if (!parent) throw new WorkspaceCommandError(say("commandError.parentMissing"));
    const option = this.model(input.modelId);
    const unit = MockWorkspaceSource.unitOf(option);
    const wanted = MOCK_PRESETS[unit][input.budgetPresetId];
    const room = parent.spend.unit === unit && parent.spend.remaining !== null ? Math.max(parent.spend.remaining, 0) : wanted;
    const id = this.nextId("agent");
    this.emit({
      type: "agentCreated",
      by: { kind: "user" },
      agent: this.buildAgent({
        id,
        name: input.name,
        parentId: parent.id,
        modelId: option.model.id,
        folder: input.folder ?? parent.folder,
        budget: Math.min(wanted, room),
        spent: 0,
        origin: "canvas",
      }),
    });
    return id;
  }

  updateAgent(agentId: AgentId, change: { readonly modelId?: string; readonly permissionMode?: PermissionMode }): void {
    const agent = this.agent(agentId);
    if (!agent) return;
    const option = change.modelId ? this.model(change.modelId) : null;
    this.emit({
      type: "agentUpdated",
      agent: {
        ...agent,
        ...(option ? { model: option.model, harness: option.harness } : {}),
        ...(change.permissionMode ? { permissionMode: change.permissionMode } : {}),
      },
    });
  }

  async connect(input: ConnectInput): Promise<void> {
    await this.delay(this.latencyMs);
    if (input.from === input.to) return;
    if (!this.agent(input.from) || !this.agent(input.to)) throw new WorkspaceCommandError(say("commandError.agentMissing"));
    const exists = this.world.state.links.some(
      (link) =>
        (link.from === input.from && link.to === input.to) || (link.from === input.to && link.to === input.from),
    );
    if (exists) return;
    this.emit({ type: "linkCreated", link: { id: this.nextId("link"), from: input.from, to: input.to } });
  }

  async grantBudget(agentId: AgentId, amount: number, unit: BudgetUnit): Promise<void> {
    await this.delay(this.latencyMs);
    const agent = this.agent(agentId);
    if (!agent) throw new WorkspaceCommandError(say("commandError.agentMissing"));
    if (agent.spend.unit !== unit) throw new WorkspaceCommandError(say("commandError.noOpenTask"));
    this.emit({
      type: "spendChanged",
      agentId,
      spend: MockWorkspaceSource.spend(unit, (agent.spend.budget ?? 0) + amount, agent.spend.spent ?? 0, agent.spend),
      contextUsage: agent.contextUsage,
    });
  }

  async disconnect(input: ConnectInput): Promise<void> {
    await this.delay(this.latencyMs);
    this.emit({ type: "linkRemoved", from: input.from, to: input.to });
  }

  async approve(approvalId: string): Promise<void> {
    await this.delay(this.latencyMs);
    const approval = this.world.state.approvals.find((candidate) => candidate.id === approvalId);
    if (!approval) return;
    this.emit({ type: "approvalResolved", approvalId, decision: "approved" });
    const agentId = approval.agentId;
    this.setState(agentId, "usingTool", this.activityFor(approval.kind, approval.subject));
    this.later(agentId, 3200, () => this.finishTask(agentId));
  }

  async deny(approvalId: string): Promise<void> {
    await this.delay(this.latencyMs);
    const approval = this.world.state.approvals.find((candidate) => candidate.id === approvalId);
    if (!approval) return;
    this.emit({ type: "approvalResolved", approvalId, decision: "denied" });
    const agentId = approval.agentId;
    this.setState(agentId, "thinking", say("activity.lookingElsewhere"));
    this.later(agentId, 2600, () => this.setState(agentId, "idle", null));
  }

  async stop(agentId: AgentId): Promise<void> {
    await this.delay(this.latencyMs);
    this.stopNow(agentId);
  }

  async stopAll(): Promise<void> {
    await this.delay(this.latencyMs);
    for (const agent of AgentGraph.of(this.world.state).activeAgents()) this.stopNow(agent.id);
  }

  async deleteAgent(agentId: AgentId): Promise<void> {
    await this.delay(this.latencyMs);
    if (agentId === this.world.state.mainAgentId) throw new WorkspaceCommandError(say("commandError.mainNotDeletable"));
    if (!this.agent(agentId)) return;
    const removed = [agentId, ...AgentGraph.of(this.world.state).descendants(agentId)];
    for (const id of removed) this.bumpGeneration(id);
    this.emit({ type: "agentDeleted", agentIds: removed });
  }

  private seed(): void {
    const now = this.clock.now();
    const minutes = (value: number) => now - value * 60_000;
    this.world.hydrate({
      sequence: 0,
      mainAgentId: MAIN_ID,
      agents: [],
      links: [],
      conversation: [],
      approvals: [],
      permissionMode: "readFreely",
      usage: MOCK_USAGE,
      models: MOCK_MODELS,
    });
    const seedEvent = (draft: WorkspaceEventDraft, at: number) => {
      this.world.apply({ ...draft, sequence: this.world.state.sequence + 1, at } as WorkspaceEvent);
    };
    seedEvent(
      {
        type: "agentCreated",
        by: { kind: "user" },
        agent: this.buildAgent({
          id: MAIN_ID,
          name: "One",
          parentId: null,
          modelId: "claude-opus-4-5",
          folder: "~",
          budget: null,
          spent: 1.84,
          origin: "main",
          contextUsage: 0.38,
        }),
      },
      minutes(42),
    );
    seedEvent(
      {
        type: "messageSent",
        from: { kind: "user" },
        to: { kind: "agent", id: MAIN_ID },
        text: "Ship the new checkout this week and keep the docs in sync with the API.",
        attachments: [{ id: "attachment-seed", name: "checkout-spec.md", kind: "file", size: 18_400 }],
      },
      minutes(40),
    );
    seedEvent(
      {
        type: "agentCreated",
        by: { kind: "agent", id: MAIN_ID },
        agent: this.buildAgent({
          id: "storefront",
          name: "Storefront",
          parentId: MAIN_ID,
          modelId: "claude-sonnet-4-5-cc",
          folder: "~/projects/shop/web",
          budget: 10,
          spent: 2.6,
          state: "usingTool",
          activity: say("activity.editingFile", { file: "summary.tsx" }),
          contextUsage: 0.52,
        }),
      },
      minutes(39),
    );
    seedEvent(
      {
        type: "taskSent",
        from: MAIN_ID,
        to: "storefront",
        text: "Build the new checkout summary and make the e2e tests pass.",
      },
      minutes(39),
    );
    seedEvent(
      {
        type: "agentCreated",
        by: { kind: "agent", id: MAIN_ID },
        agent: this.buildAgent({
          id: "api",
          name: "API",
          parentId: MAIN_ID,
          modelId: "gpt-5-codex",
          folder: "~/projects/shop/api",
          budget: 5,
          spent: 1.8,
          state: "thinking",
          activity: say("activity.planningEndpoint"),
          contextUsage: 0.44,
        }),
      },
      minutes(38),
    );
    seedEvent(
      {
        type: "taskSent",
        from: MAIN_ID,
        to: "api",
        text: "Add POST /checkout with totals, taxes and shipping.",
      },
      minutes(38),
    );
    seedEvent(
      {
        type: "agentCreated",
        by: { kind: "agent", id: "storefront" },
        agent: this.buildAgent({
          id: "checkout-tests",
          name: "Checkout tests",
          parentId: "storefront",
          modelId: "claude-haiku-4-5",
          folder: "~/projects/shop/web/e2e",
          budget: 1_000_000,
          spent: 840_000,
          state: "usingTool",
          activity: say("activity.runningTests"),
          contextUsage: 0.71,
        }),
      },
      minutes(21),
    );
    seedEvent(
      {
        type: "taskSent",
        from: "storefront",
        to: "checkout-tests",
        text: "Run the checkout e2e suite and report every failure.",
      },
      minutes(21),
    );
    seedEvent({ type: "linkCreated", link: { id: "link-storefront-api", from: "storefront", to: "api" } }, minutes(18));
    seedEvent(
      {
        type: "consulted",
        from: "storefront",
        to: "api",
        phase: "ask",
        text: "Will the endpoint return prices in cents?",
      },
      minutes(18),
    );
    seedEvent(
      {
        type: "consulted",
        from: "api",
        to: "storefront",
        phase: "answer",
        text: "Yes, every amount is an integer in cents.",
      },
      minutes(17),
    );
  }

  private start(): void {
    if (this.started || this.disposed) return;
    this.started = true;
    this.clock.every(900, () => this.spendTick());
    this.runScript();
    if (this.ambient) this.clock.after(26_000, () => this.clock.every(5200, () => this.ambientTick()));
  }

  private runScript(): void {
    const at = (ms: number, step: () => void) => this.clock.after(ms, step);
    at(1200, () => this.setState(MAIN_ID, "thinking", say("activity.planningDocs")));
    at(2600, () => {
      this.setState(MAIN_ID, "delegating", say("activity.creating", { agent: "Docs" }));
      this.emit({
        type: "agentCreated",
        by: { kind: "agent", id: MAIN_ID },
        agent: this.buildAgent({
          id: "docs",
          name: "Docs",
          parentId: MAIN_ID,
          modelId: "gemini-2-5-pro",
          folder: "~/projects/shop/docs",
          budget: 1_000_000,
          spent: 0,
        }),
      });
    });
    at(3700, () => {
      if (!this.agent("docs")) return;
      this.emit({
        type: "taskSent",
        from: MAIN_ID,
        to: "docs",
        text: "Update the API reference for the new checkout endpoints.",
      });
      this.setState("docs", "thinking", say("activity.readingTask"));
      this.setState(MAIN_ID, "idle", null);
    });
    at(4600, () => {
      if (!this.agent("api")) return;
      this.setState("api", "waitingForYou", say("activity.waitingApproval"));
      this.requestApproval("api", "runCommand", "pnpm prisma migrate dev", say("approvalReason.ordersTable"));
    });
    at(5800, () => this.consult("storefront", "api", MOCK_CONSULTS[0] ?? "", MOCK_CONSULT_ANSWERS[0] ?? ""));
    at(9200, () => {
      if (!this.agent("docs")) return;
      this.setState("docs", "waitingForYou", say("activity.waitingAnswer", { agent: "One" }));
      this.emit({
        type: "questionAsked",
        from: "docs",
        to: MAIN_ID,
        text: "Should the reference keep the deprecated v1 routes?",
      });
    });
    at(11_400, () => {
      if (!this.agent("docs")) return;
      this.emit({
        type: "messageSent",
        from: { kind: "agent", id: MAIN_ID },
        to: { kind: "agent", id: "docs" },
        text: "Keep v1 on a separate legacy page.",
        attachments: [],
      });
      this.setState("docs", "usingTool", say("activity.editingFile", { file: "reference/checkout.md" }));
    });
    at(12_600, () => {
      if (!this.agent("api")) return;
      this.emit({
        type: "agentCreated",
        by: { kind: "agent", id: "api" },
        agent: this.buildAgent({
          id: "migrations",
          name: "Migrations",
          parentId: "api",
          modelId: "deepseek-v3",
          folder: "~/projects/shop/api/prisma",
          budget: 200_000,
          spent: 0,
        }),
      });
    });
    at(13_500, () => {
      if (!this.agent("migrations")) return;
      this.emit({
        type: "taskSent",
        from: "api",
        to: "migrations",
        text: "Write a reversible migration for the orders table.",
      });
      this.setState("migrations", "usingTool", say("activity.generatingMigration"));
    });
    at(17_000, () => {
      if (!this.agent("migrations")) return;
      this.setState("migrations", "error", say("error.shadowDatabase"));
      this.emit({
        type: "resultReturned",
        from: "migrations",
        to: "api",
        text: "The migration failed because the shadow database is unreachable.",
      });
    });
    at(15_200, () => {
      if (!this.agent("storefront")) return;
      this.setState("storefront", "waitingForYou", say("activity.waitingApproval"));
      this.requestApproval(
        "storefront",
        "writeFile",
        "src/checkout/summary.tsx",
        say("approvalReason.checkoutSummary"),
      );
    });
    at(19_400, () => {
      if (!this.agent("checkout-tests") || !this.agent("storefront")) return;
      this.emit({
        type: "resultReturned",
        from: "checkout-tests",
        to: "storefront",
        text: "Ran 42 checkout tests before the credit ran out. 40 passed and 2 were skipped.",
      });
    });
    at(22_000, () => {
      if (!this.agent("docs")) return;
      this.emit({
        type: "resultReturned",
        from: "docs",
        to: MAIN_ID,
        text: "The checkout reference is updated, with v1 moved to a legacy page.",
      });
      this.setState("docs", "done", null);
      this.setState(MAIN_ID, "thinking", say("activity.reviewing"));
    });
    at(24_500, () => this.setState(MAIN_ID, "idle", null));
  }

  private ambientTick(): void {
    const graph = AgentGraph.of(this.world.state);
    const agents = this.world.state.agentOrder
      .map((id) => this.world.state.agents[id])
      .filter((agent): agent is Agent => Boolean(agent));
    const children = agents.filter((agent) => agent.parentId !== null);
    const working = children.filter((agent) => agent.state === "usingTool" || agent.state === "thinking");
    const resting = children.filter((agent) => agent.state === "idle" || agent.state === "done");
    const roll = this.random();
    if (working.length > 0 && roll < 0.35) {
      const agent = this.pick(working);
      if (agent) this.finishTask(agent.id);
      return;
    }
    if (resting.length > 0 && roll < 0.65) {
      const agent = this.pick(resting);
      const parentId = agent ? graph.parent(agent.id) : null;
      if (agent && parentId) this.assign(parentId, agent.id, this.pick(MOCK_TOOL_ACTIVITIES) ?? say("activity.working"));
      return;
    }
    if (roll < 0.82) {
      const link = this.pick(this.world.state.links);
      if (link) {
        const index = Math.floor(this.random() * MOCK_CONSULTS.length);
        this.consult(link.from, link.to, MOCK_CONSULTS[index] ?? "", MOCK_CONSULT_ANSWERS[index] ?? "");
      }
      return;
    }
    const asker = this.pick(working);
    const parentId = asker ? graph.parent(asker.id) : null;
    if (asker && parentId) {
      this.setState(asker.id, "waitingForYou", say("activity.waitingAnswer", { agent: this.agent(parentId)?.name ?? "" }));
      this.emit({ type: "questionAsked", from: asker.id, to: parentId, text: this.pick(MOCK_QUESTIONS) ?? "" });
      this.later(asker.id, 2400, () => {
        this.emit({
          type: "messageSent",
          from: { kind: "agent", id: parentId },
          to: { kind: "agent", id: asker.id },
          text: "Yes, go ahead.",
          attachments: [],
        });
        this.setState(asker.id, "usingTool", this.pick(MOCK_TOOL_ACTIVITIES) ?? say("activity.working"));
      });
    }
  }

  private spendTick(): void {
    const state = this.world.state;
    const spent = new Map<string, { usd: number; points: number }>();
    for (const id of state.agentOrder) {
      const agent = state.agents[id];
      if (!agent || !SPENDING_STATES.has(agent.state)) continue;
      const unit = agent.spend.unit ?? MockWorkspaceSource.unitOf(agent);
      const weight = agent.model.id.includes("opus") ? 1.6 : agent.model.id.includes("haiku") ? 0.6 : 1;
      const step = (unit === "tokens" ? 4000 + this.random() * 16000 : unit === "usd" ? 0.002 + this.random() * 0.01 : 0.05 + this.random() * 0.2) * weight;
      const budget = agent.spend.budget;
      const next = MockWorkspaceSource.spend(unit, budget, (agent.spend.spent ?? 0) + step, agent.spend);
      this.emit({ type: "spendChanged", agentId: id, spend: next, contextUsage: Math.min(0.96, agent.contextUsage + step / 50) });
      const key = MockWorkspaceSource.providerOf(agent);
      const total = spent.get(key) ?? { usd: 0, points: 0 };
      spent.set(key, unit === "percent" ? { ...total, points: total.points + step } : { ...total, usd: total.usd + (unit === "tokens" ? step * 0.000006 : step) });
      if (next.level === "overBudget") {
        this.setState(id, "overBudget", null);
      } else if (next.level === "finishNow" && agent.state !== "finishing") {
        this.setState(id, "finishing", say("activity.wrappingUp"));
        this.emit({ type: "noticeRaised", agentId: id, tone: "warning", message: say("notice.finishNow", { agent: agent.name }) });
      }
    }
    if (spent.size === 0) return;
    const usage: UsageOverview = {
      ...state.usage,
      providers: state.usage.providers.map((entry) => {
        const delta = spent.get(entry.provider);
        if (!delta) return entry;
        return {
          ...entry,
          windows: entry.windows.map((window) => ({ ...window, percent: Math.min(100, window.percent + delta.points / (window.minutes && window.minutes > 600 ? 6 : 1)) })),
          day: entry.day === null ? null : entry.day + delta.usd,
          month: entry.month === null ? null : entry.month + delta.usd,
        };
      }),
    };
    this.emit({ type: "usageChanged", usage });
  }

  private static unitOf(option: { readonly harness: unknown }): BudgetUnit {
    return option.harness ? "percent" : "tokens";
  }

  private static providerOf(agent: Agent): string {
    if (agent.harness) return agent.harness.id === "claudeCode" ? "claude-code" : agent.harness.id === "codex" ? "codex" : agent.harness.id;
    return agent.model.provider;
  }

  private static spend(unit: BudgetUnit, budget: number | null, spent: number, previous?: AgentSpend): AgentSpend {
    const remaining = budget === null ? null : budget - spent;
    const ratio = budget ? spent / budget : 0;
    const level = budget === null ? "normal" : ratio >= 1.05 ? "overBudget" : ratio >= 1 ? "finishNow" : ratio >= 0.8 ? "warning" : "normal";
    return {
      unit,
      budget,
      spent,
      remaining,
      closed: false,
      level,
      usd: unit === "usd" ? spent : unit === "tokens" ? spent * 0.000006 : null,
      percent: unit === "percent" ? spent : null,
      estimated: unit !== "percent" && spent > 0,
      turns: (previous?.turns ?? 0) + (previous ? 0 : Math.round(spent * 4)),
      milliseconds: previous?.milliseconds ?? 0,
    };
  }

  private respondToMessage(agentId: AgentId, text: string): void {
    this.later(agentId, 500, () => this.setState(agentId, "thinking", say("activity.readingMessage")));
    this.later(agentId, 2300, () => {
      const graph = AgentGraph.of(this.world.state);
      const candidates = graph
        .children(agentId)
        .map((id) => this.agent(id))
        .filter((agent): agent is Agent => Boolean(agent && agent.state !== "error" && agent.state !== "overBudget"));
      const lowered = text.toLowerCase();
      const target =
        candidates.find((agent) => lowered.includes(agent.name.toLowerCase())) ??
        candidates.find((agent) => agent.state === "idle" || agent.state === "done");
      if (agentId === MAIN_ID && target) {
        this.setState(agentId, "delegating", say("activity.briefing", { agent: target.name }));
        this.later(agentId, 900, () => {
          this.assign(agentId, target.id, say("activity.readingTask"), text);
          this.reply(
            agentId,
            `I asked **${target.name}** to take this on.\n\n- Read the current \`checkout\` flow\n- Fix the tax step and run the tests\n\n\`\`\`ts\nconst total = subtotal + tax + shipping;\n\`\`\`\n\n> I will report back when it is done.\n\nNotes go in [the checkout doc](https://example.com/checkout).`,
          );
          this.setState(agentId, "idle", null);
        });
        return;
      }
      this.setState(agentId, "usingTool", this.pick(MOCK_TOOL_ACTIVITIES) ?? say("activity.working"));
      this.later(agentId, 3600, () => {
        const agent = this.agent(agentId);
        this.reply(
          agentId,
          agent?.folder
            ? `Done. I checked \`checkout/tax.ts\` and fixed the tax step.\n\n**What changed**\n\n- Taxes come from \`TaxTable\`, not the cart total\n- Shipping is rounded once, at the end\n\n\`\`\`ts\nconst total = subtotal + tax + shipping;\n\`\`\`\n\nDetails are in [the checkout notes](https://example.com/checkout).`
            : "Done. Tell me if you want me to go further.",
        );
        this.setState(agentId, "done", null);
      });
    });
  }

  private assign(parentId: AgentId, childId: AgentId, activity: LocalizedText, text?: string): void {
    const child = this.agent(childId);
    const parent = this.agent(parentId);
    if (!child || !parent) return;
    this.emit({
      type: "taskSent",
      from: parentId,
      to: childId,
      text: text ?? "Pick up the next item on the checkout list.",
    });
    const unit = child.spend.unit ?? MockWorkspaceSource.unitOf(child);
    const wanted = child.spend.budget ?? MOCK_PRESETS[unit].medium;
    const grant = parent.spend.unit === unit && parent.spend.remaining !== null ? Math.min(wanted, Math.max(parent.spend.remaining, 0)) : wanted;
    this.emit({
      type: "spendChanged",
      agentId: childId,
      spend: MockWorkspaceSource.spend(unit, grant, 0, child.spend),
      contextUsage: child.contextUsage,
    });
    this.setState(childId, "thinking", this.pick(MOCK_THINKING_ACTIVITIES) ?? say("activity.readingTask"));
    this.later(childId, 1600, () => this.setState(childId, "usingTool", activity));
  }

  private finishTask(agentId: AgentId): void {
    const agent = this.agent(agentId);
    if (!agent) return;
    const parentId = AgentGraph.of(this.world.state).parent(agentId);
    if (parentId) {
      this.emit({ type: "resultReturned", from: agentId, to: parentId, text: this.pick(MOCK_RESULTS) ?? "" });
    } else {
      this.reply(agentId, this.pick(MOCK_RESULTS) ?? "");
    }
    this.setState(agentId, "done", null);
  }

  private consult(from: AgentId, to: AgentId, question: string, answer: string): void {
    if (!this.agent(from) || !this.agent(to)) return;
    this.emit({ type: "consulted", from, to, phase: "ask", text: question });
    this.later(to, 1700, () => {
      if (!this.agent(from)) return;
      this.emit({ type: "consulted", from: to, to: from, phase: "answer", text: answer });
    });
  }

  private reply(agentId: AgentId, text: string): void {
    if (!this.agent(agentId)) return;
    this.emit({
      type: "messageSent",
      from: { kind: "agent", id: agentId },
      to: { kind: "user" },
      text,
      attachments: [],
    });
  }

  private requestApproval(agentId: AgentId, kind: ApprovalKind, subject: string, reason: LocalizedText): void {
    const agent = this.agent(agentId);
    if (!agent) return;
    this.emit({
      type: "approvalRequested",
      approval: {
        id: this.nextId("approval"),
        agentId,
        kind,
        subject,
        reason,
        folder: agent.folder,
        at: this.clock.now(),
      },
    });
  }

  private stopNow(agentId: AgentId): void {
    const agent = this.agent(agentId);
    if (!agent || !AgentGraph.isActive(agent.state)) return;
    this.bumpGeneration(agentId);
    this.emit({ type: "stateChanged", agentId, state: "idle", activity: null, cause: "stoppedByYou" });
  }

  private setState(agentId: AgentId, state: AgentState, activity: LocalizedText | null): void {
    const agent = this.agent(agentId);
    if (!agent) return;
    if (agent.state === state && agent.activity?.key === activity?.key && JSON.stringify(agent.activity?.params) === JSON.stringify(activity?.params)) return;
    if (agent.state === "overBudget" && state !== "idle") return;
    this.emit({ type: "stateChanged", agentId, state, activity, cause: "agent" });
  }

  private later(agentId: AgentId, delayMs: number, task: () => void): void {
    const generation = this.generations.get(agentId) ?? 0;
    this.clock.after(delayMs, () => {
      if ((this.generations.get(agentId) ?? 0) !== generation) return;
      if (!this.agent(agentId)) return;
      task();
    });
  }

  private bumpGeneration(agentId: AgentId): void {
    this.generations.set(agentId, (this.generations.get(agentId) ?? 0) + 1);
  }

  private emit(draft: WorkspaceEventDraft): void {
    if (this.disposed) return;
    const event = { ...draft, sequence: this.world.state.sequence + 1, at: this.clock.now() } as WorkspaceEvent;
    this.world.apply(event);
    for (const listener of this.listeners) listener(event);
  }

  private buildAgent(spec: AgentSpec): Agent {
    const option = this.model(spec.modelId);
    const parent = spec.parentId ? this.agent(spec.parentId) : undefined;
    return {
      id: spec.id,
      name: spec.name,
      parentId: spec.parentId,
      origin: spec.origin ?? (spec.parentId ? "delegated" : "main"),
      model: option.model,
      harness: option.harness,
      folder: spec.folder,
      state: spec.state ?? "idle",
      activity: spec.activity ?? null,
      spend: MockWorkspaceSource.spend(MockWorkspaceSource.unitOf(option), spec.budget, spec.spent),
      permissionMode: parent?.permissionMode ?? "readFreely",
      delegationDepth: parent ? Math.max(0, parent.delegationDepth - 1) : 3,
      contextUsage: spec.contextUsage ?? 0.06,
      createdAt: this.clock.now(),
    };
  }

  private activityFor(kind: ApprovalKind, subject: string): LocalizedText {
    switch (kind) {
      case "runCommand":
        return say("activity.runningCommand", { command: subject });
      case "writeFile":
        return say("activity.editingFile", { file: subject });
      case "network":
        return say("activity.reaching", { host: subject });
      case "readSensitive":
        return say("activity.readingFile", { file: subject });
      case "mergeWork":
        return say("activity.merging");
    }
  }

  private model(modelId: string): ModelOption {
    const found =
      MOCK_MODELS.find((option) => option.model.id === modelId) ?? this.resolveModel?.(modelId) ?? MOCK_MODELS[0];
    if (!found) throw new WorkspaceCommandError(say("commandError.noModels"));
    return found;
  }

  private agent(id: AgentId): Agent | undefined {
    return this.world.state.agents[id];
  }

  private pick<T>(items: readonly T[]): T | undefined {
    if (items.length === 0) return undefined;
    return items[Math.floor(this.random() * items.length)];
  }

  private nextId(prefix: string): string {
    this.counter += 1;
    return `${prefix}-${this.counter}-${Math.floor(this.random() * 1e6).toString(36)}`;
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => this.clock.after(ms, resolve));
  }
}

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
