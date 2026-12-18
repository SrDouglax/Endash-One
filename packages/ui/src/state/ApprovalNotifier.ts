import type { ApprovalRequest } from "../data/types";
import type { SystemNotifier } from "../data/SystemNotifier";
import type { I18n } from "../i18n/I18n";
import { AgentGraph } from "./AgentGraph";
import type { ViewStore } from "./ViewStore";
import type { WorkspaceStore } from "./WorkspaceStore";

export class ApprovalNotifier {
  private known = new Set<string>();
  private primed = false;
  private detachStore: (() => void) | null = null;
  private detachActivate: (() => void) | null = null;

  constructor(
    private readonly workspace: WorkspaceStore,
    private readonly view: ViewStore,
    private readonly i18n: I18n,
    private readonly notifier: SystemNotifier | null,
  ) {}

  start(): void {
    this.stop();
    this.detachStore = this.workspace.api.subscribe((state) => this.sync(state.status === "ready", state.approvals));
    this.detachActivate = this.notifier?.onActivate((id) => this.activate(id)) ?? null;
    const state = this.workspace.state;
    this.sync(state.status === "ready", state.approvals);
  }

  stop(): void {
    this.detachStore?.();
    this.detachActivate?.();
    this.detachStore = null;
    this.detachActivate = null;
  }

  activate(id: string): void {
    const approval = this.workspace.state.approvals.find((candidate) => candidate.id === id);
    if (!approval) return;
    this.view.requestReveal(approval.agentId, AgentGraph.of(this.workspace.state).ancestors(approval.agentId));
    this.view.focusApproval(id);
  }

  private sync(ready: boolean, approvals: readonly ApprovalRequest[]): void {
    if (!ready) return;
    const current = new Set(approvals.map((approval) => approval.id));
    if (!this.primed) {
      this.primed = true;
      this.known = current;
      return;
    }
    for (const approval of approvals) {
      if (!this.known.has(approval.id)) this.arrive(approval);
    }
    for (const id of this.known) {
      if (!current.has(id)) this.notifier?.dismiss(id);
    }
    this.known = current;
  }

  private arrive(approval: ApprovalRequest): void {
    const name = this.workspace.state.agents[approval.agentId]?.name ?? this.i18n.t("app.removedAgent");
    const kind = this.i18n.t(`approvalKind.${approval.kind}`);
    this.view.announce(this.i18n.t("approvals.arrived", { name, kind }));
    this.notifier?.show({
      id: approval.id,
      title: this.i18n.t("approvals.noticeTitle", { name }),
      body: `${kind}\n${approval.subject}`,
    });
  }
}

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
