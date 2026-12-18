import { DraftSync } from "./DraftSync";
import { pulseLifetime } from "../actions/actionCatalog";
import {
  WorkspaceCommandError,
  type AgentWorkspaceSource,
  type AttachmentDraft,
  type CreateAgentInput,
  type Unsubscribe,
} from "../data/AgentWorkspaceSource";
import type { WorkspaceEvent } from "../data/events";
import type { Agent, AgentId, BudgetUnit } from "../data/types";
import type { I18n } from "../i18n/I18n";
import { AgentGraph } from "./AgentGraph";
import { EventNarrator } from "./EventNarrator";
import type { ViewStore } from "./ViewStore";
import type { WorkspaceStore } from "./WorkspaceStore";

export interface ControllerTiming {
  readonly departureMs: number;
}

export class WorkspaceController {
  private unsubscribe: Unsubscribe | null = null;
  private buffer: WorkspaceEvent[] | null = null;
  private readonly narrator: EventNarrator;

  constructor(
    private readonly source: AgentWorkspaceSource,
    readonly workspace: WorkspaceStore,
    readonly view: ViewStore,
    private readonly i18n: I18n,
    private readonly timing: ControllerTiming = { departureMs: 320 },
  ) {
    this.narrator = new EventNarrator(i18n);
    this.drafts = new DraftSync(view, source.drafts ?? null, source.attachmentStore ?? null, (error) => this.fail(error));
  }

  readonly drafts: DraftSync;

  get pagesConversation(): boolean {
    return typeof this.source.loadConversationHistory === "function";
  }

  async loadConversationHistory(agentId: AgentId): Promise<boolean> {
    const load = this.source.loadConversationHistory?.bind(this.source);
    if (!load) return false;
    try {
      return await load(agentId);
    } catch (error) {
      this.fail(error);
      return true;
    }
  }

  async start(): Promise<void> {
    this.stop();
    if (this.workspace.state.status === "failed") this.workspace.markLoading();
    this.buffer = [];
    this.unsubscribe = this.source.subscribe((event) => {
      if (this.buffer) this.buffer.push(event);
      else this.handle(event);
    });
    try {
      const snapshot = await this.source.loadSnapshot();
      this.workspace.hydrate(snapshot);
      const pending = this.buffer ?? [];
      this.buffer = null;
      for (const event of pending) this.handle(event);
      this.drafts.start();
    } catch (error) {
      this.buffer = null;
      this.workspace.markFailed(this.describe(error));
    }
  }

  stop(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.drafts.stop();
  }

  dispose(): void {
    this.stop();
    this.drafts.dispose();
    this.view.dispose();
    this.source.dispose();
  }

  get supportsAttachments(): boolean {
    return this.source.supportsAttachments !== false;
  }

  get pagesApprovalHistory(): boolean {
    return typeof this.source.loadApprovalHistory === "function";
  }

  async loadApprovalHistory(agentId: AgentId, before: number | null, limit: number): Promise<number | null> {
    const load = this.source.loadApprovalHistory?.bind(this.source);
    if (!load) return 0;
    try {
      return (await load(agentId, before, limit)).length;
    } catch (error) {
      this.fail(error);
      return null;
    }
  }

  async grantBudget(agentId: AgentId, amount: number, unit: BudgetUnit): Promise<void> {
    const ok = await this.run(() => this.source.grantBudget(agentId, amount, unit));
    if (ok) this.view.toast(this.i18n.t("toast.budgetAdded", { amount: this.i18n.getSnapshot().format.budget(amount, unit), name: this.name(agentId) }));
  }

  async disconnect(from: AgentId, to: AgentId): Promise<void> {
    const ok = await this.run(() => this.source.disconnect({ from, to }));
    if (ok) this.view.toast(this.i18n.t("toast.disconnected", { a: this.name(from), b: this.name(to) }));
  }

  async sendMessage(to: AgentId, text: string, attachments: readonly AttachmentDraft[]): Promise<boolean> {
    const ids = attachments.flatMap((attachment) => (attachment.id ? [attachment.id] : []));
    const ok = await this.run(async () => {
      await this.drafts.commit(to, text.trim(), ids);
      await this.source.sendMessage({ to, text, attachments });
    });
    if (ok) this.drafts.sent(to);
    return ok;
  }

  async createAgent(input: CreateAgentInput): Promise<AgentId | null> {
    try {
      const id = await this.source.createAgent(input);
      this.view.reveal(id, false);
      this.view.toast(this.i18n.t("toast.created", { name: input.name }));
      return id;
    } catch (error) {
      this.fail(error);
      return null;
    }
  }

  async connect(from: AgentId, to: AgentId): Promise<void> {
    this.view.stopConnecting();
    if (from === to) return;
    const ok = await this.run(() => this.source.connect({ from, to }));
    if (ok) this.view.toast(this.i18n.t("toast.connected", { a: this.name(from), b: this.name(to) }));
  }

  async approve(approvalId: string): Promise<void> {
    const subject = this.workspace.state.approvals.find((approval) => approval.id === approvalId)?.subject ?? "";
    const ok = await this.run(() => this.source.approve(approvalId));
    if (ok) this.view.toast(this.i18n.t("toast.approved", { subject }));
  }

  async deny(approvalId: string): Promise<void> {
    const subject = this.workspace.state.approvals.find((approval) => approval.id === approvalId)?.subject ?? "";
    const ok = await this.run(() => this.source.deny(approvalId));
    if (ok) this.view.toast(this.i18n.t("toast.denied", { subject }));
  }

  async stopAgent(agentId: AgentId): Promise<void> {
    const ok = await this.run(() => this.source.stop(agentId));
    if (ok) this.view.toast(this.i18n.t("toast.stopped", { name: this.name(agentId) }));
  }

  async stopAll(): Promise<void> {
    const count = AgentGraph.of(this.workspace.state).activeAgents().length;
    const ok = await this.run(() => this.source.stopAll());
    if (ok) this.view.toast(this.i18n.t("toast.stoppedAll", { count }));
  }

  async deleteAgent(agentId: AgentId): Promise<void> {
    const name = this.name(agentId);
    const ok = await this.run(() => this.source.deleteAgent(agentId));
    this.view.requestDelete(null);
    if (ok) this.view.toast(this.i18n.t("toast.deleted", { name }));
  }

  private handle(event: WorkspaceEvent): void {
    const before = this.workspace.state;
    if (event.type === "agentDeleted") {
      const leaving = event.agentIds
        .map((id) => before.agents[id])
        .filter((agent): agent is Agent => Boolean(agent));
      this.view.depart(leaving, this.timing.departureMs);
    }
    if (!this.workspace.apply(event)) return;
    const after = this.workspace.state;
    this.react(event);
    const line = this.narrator.narrate(event, before, after);
    if (line) this.view.announce(line);
  }

  private react(event: WorkspaceEvent): void {
    switch (event.type) {
      case "agentCreated":
        if (event.by.kind === "agent") {
          this.view.addPulse("createAgent", event.by.id, event.agent.id, pulseLifetime("createAgent"));
        }
        return;
      case "taskSent":
        this.view.addPulse("sendTask", event.from, event.to, pulseLifetime("sendTask"));
        return;
      case "resultReturned":
        this.view.addPulse("returnResult", event.from, event.to, pulseLifetime("returnResult"));
        return;
      case "questionAsked":
        this.view.addPulse("askParent", event.from, event.to, pulseLifetime("askParent"));
        return;
      case "consulted":
        this.view.addPulse("consult", event.from, event.to, pulseLifetime("consult"), event.phase === "answer");
        return;
      case "messageSent":
        if (event.from.kind === "agent" && event.to.kind === "agent") {
          this.view.addPulse("sendTask", event.from.id, event.to.id, pulseLifetime("sendTask"));
        }
        return;
      case "noticeRaised":
        this.view.toast(this.i18n.text(event.message), event.tone === "error" ? "danger" : "neutral");
        return;
      default:
        return;
    }
  }

  private async run(command: () => Promise<void>): Promise<boolean> {
    try {
      await command();
      return true;
    } catch (error) {
      this.fail(error);
      return false;
    }
  }

  private fail(error: unknown): void {
    this.view.toast(this.i18n.t("toast.failed", { reason: this.describe(error) }), "danger", 5200);
  }

  private describe(error: unknown): string {
    if (error instanceof WorkspaceCommandError) return this.i18n.text(error);
    if (error instanceof Error) return error.message;
    return String(error);
  }

  private name(agentId: AgentId): string {
    return this.workspace.state.agents[agentId]?.name ?? this.i18n.t("app.removedAgent");
  }
}

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
