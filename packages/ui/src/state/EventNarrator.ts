import type { WorkspaceEvent } from "../data/events";
import type { AgentId, Party } from "../data/types";
import type { I18n } from "../i18n/I18n";
import type { WorkspaceState } from "./WorkspaceStore";

export class EventNarrator {
  constructor(private readonly i18n: I18n) {}

  narrate(event: WorkspaceEvent, before: WorkspaceState, after: WorkspaceState): string | null {
    const t = this.i18n.t.bind(this.i18n);
    const name = (id: AgentId) => after.agents[id]?.name ?? before.agents[id]?.name ?? t("app.removedAgent");
    switch (event.type) {
      case "agentCreated":
        return event.by.kind === "agent"
          ? t("narration.created", { parent: name(event.by.id), child: event.agent.name })
          : t("narration.createdByYou", { child: event.agent.name });
      case "resultReturned":
        return t("narration.resultReturned", { from: name(event.from), to: name(event.to) });
      case "questionAsked":
        return t("narration.questionAsked", { from: name(event.from), to: name(event.to) });
      case "messageSent":
        return event.from.kind === "agent" && event.to.kind === "user"
          ? t("narration.replied", { from: this.partyName(event.from, name) })
          : null;
      case "approvalRequested":
        return t("narration.approvalRequested", { agent: name(event.approval.agentId), subject: event.approval.subject });
      case "stateChanged": {
        if (before.agents[event.agentId]?.state === event.state) return null;
        if (event.state === "error") return t("narration.error", { agent: name(event.agentId) });
        if (event.state === "overBudget") return t("narration.overBudget", { agent: name(event.agentId) });
        if (event.state === "done") return t("narration.done", { agent: name(event.agentId) });
        return null;
      }
      case "agentDeleted":
        return t("narration.deleted", { count: event.agentIds.length });
      case "noticeRaised":
        return this.i18n.text(event.message);
      default:
        return null;
    }
  }

  private partyName(party: Party, name: (id: AgentId) => string): string {
    return party.kind === "user" ? this.i18n.t("app.you") : name(party.id);
  }
}

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
