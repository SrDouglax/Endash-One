import { createStore, type StoreApi } from "zustand/vanilla";
import type { ActionKind, Agent, AgentId } from "../data/types";

export type SettingsSection =
  | "providers"
  | "models"
  | "core"
  | "memory"
  | "work"
  | "mcp"
  | "imports"
  | "extensions"
  | "history"
  | "privacy";

export type BranchMode = "expanded" | "minimized" | "collapsed";

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Pulse {
  readonly id: string;
  readonly kind: ActionKind;
  readonly from: AgentId;
  readonly to: AgentId;
  readonly startedAt: number;
}

export type CanvasMenu =
  | {
      readonly kind: "actions";
      readonly screen: Point;
      readonly flow: Point;
      readonly agentId: AgentId | null;
    }
  | {
      readonly kind: "create";
      readonly screen: Point;
      readonly flow: Point | null;
      readonly parentId: AgentId;
    };

export interface Toast {
  readonly id: string;
  readonly text: string;
  readonly tone: "neutral" | "danger";
}

export type PanelFilter = "all" | "received" | "sent";

export interface ComposerAttachment {
  readonly key: string;
  readonly name: string;
  readonly kind: "file" | "image" | "folder";
  readonly size: number | null;
  readonly path: string | null;
  readonly id?: string;
  readonly status?: "uploading" | "ready" | "failed";
  readonly preview?: string | null;
}

export interface ComposerDraft {
  readonly text: string;
  readonly attachments: readonly ComposerAttachment[];
}

export const EMPTY_DRAFT: ComposerDraft = { text: "", attachments: [] };

export interface ViewState {
  readonly selectedAgentId: AgentId | null;
  readonly focusedAgentId: AgentId | null;
  readonly approvalsExpanded: boolean;
  readonly approvalFocus: { readonly id: string; readonly nonce: number } | null;
  readonly settings: SettingsSection | null;
  readonly highlightedAgentId: AgentId | null;
  readonly revealRequest: { readonly agentId: AgentId; readonly nonce: number; readonly center: boolean; readonly top?: boolean } | null;
  readonly modelSwitch: { readonly agentId: AgentId; readonly nonce: number } | null;
  readonly branchModes: Readonly<Record<AgentId, BranchMode>>;
  readonly pinned: Readonly<Record<AgentId, Point>>;
  readonly pulses: readonly Pulse[];
  readonly menu: CanvasMenu | null;
  readonly connectingFrom: AgentId | null;
  readonly pendingDelete: AgentId | null;
  readonly toasts: readonly Toast[];
  readonly departing: Readonly<Record<AgentId, Agent>>;
  readonly panelFilter: PanelFilter;
  readonly announcement: { readonly id: number; readonly text: string } | null;
  readonly composerFocus: number;
  readonly drafts: Readonly<Record<AgentId, ComposerDraft>>;
  readonly sending: Readonly<Record<AgentId, boolean>>;
}

const INITIAL_VIEW: ViewState = {
  selectedAgentId: null,
  focusedAgentId: null,
  approvalsExpanded: false,
  approvalFocus: null,
  settings: null,
  highlightedAgentId: null,
  revealRequest: null,
  modelSwitch: null,
  branchModes: {},
  pinned: {},
  pulses: [],
  menu: null,
  connectingFrom: null,
  pendingDelete: null,
  toasts: [],
  departing: {},
  panelFilter: "all",
  announcement: null,
  composerFocus: 0,
  drafts: {},
  sending: {},
};

export class ViewStore {
  readonly api: StoreApi<ViewState>;
  private sequence = 0;
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();

  constructor(initial: ViewState = INITIAL_VIEW) {
    this.api = createStore<ViewState>(() => initial);
  }

  get state(): ViewState {
    return this.api.getState();
  }

  select(agentId: AgentId | null): void {
    this.api.setState({ selectedAgentId: agentId, panelFilter: "all", ...(agentId ? { focusedAgentId: agentId } : {}) });
  }

  focus(agentId: AgentId | null): void {
    if (this.state.focusedAgentId === agentId) return;
    this.api.setState({ focusedAgentId: agentId });
  }

  setPanelFilter(filter: PanelFilter): void {
    this.api.setState({ panelFilter: filter });
  }

  setApprovalsExpanded(expanded: boolean): void {
    if (this.state.approvalsExpanded === expanded) return;
    this.api.setState({ approvalsExpanded: expanded });
  }

  focusApproval(id: string): void {
    this.api.setState({ approvalFocus: { id, nonce: (this.state.approvalFocus?.nonce ?? 0) + 1 }, menu: null });
  }

  draft(agentId: AgentId): ComposerDraft {
    return this.state.drafts[agentId] ?? EMPTY_DRAFT;
  }

  setDraft(agentId: AgentId, draft: ComposerDraft): void {
    const drafts = { ...this.state.drafts };
    if (draft.text === "" && draft.attachments.length === 0) delete drafts[agentId];
    else drafts[agentId] = draft;
    this.api.setState({ drafts });
  }

  setSending(agentId: AgentId, sending: boolean): void {
    const next = { ...this.state.sending };
    if (sending) next[agentId] = true;
    else delete next[agentId];
    this.api.setState({ sending: next });
  }

  focusComposer(): void {
    this.api.setState({ composerFocus: this.state.composerFocus + 1, selectedAgentId: null });
  }

  openSettings(section: SettingsSection | null): void {
    this.api.setState({ settings: section, menu: null });
  }

  highlight(agentId: AgentId | null): void {
    if (this.state.highlightedAgentId === agentId) return;
    this.api.setState({ highlightedAgentId: agentId });
  }

  setBranchMode(agentId: AgentId, mode: BranchMode): void {
    const branchModes = { ...this.state.branchModes };
    if (mode === "expanded") delete branchModes[agentId];
    else branchModes[agentId] = mode;
    this.api.setState({ branchModes });
  }

  openModelSwitch(agentId: AgentId): void {
    this.api.setState({ modelSwitch: { agentId, nonce: (this.state.modelSwitch?.nonce ?? 0) + 1 } });
    this.api.setState({ revealRequest: { agentId, center: true, top: true, nonce: (this.state.revealRequest?.nonce ?? 0) + 1 } });
  }

  reveal(agentId: AgentId, center = true): void {
    this.api.setState({ revealRequest: { agentId, center, nonce: (this.state.revealRequest?.nonce ?? 0) + 1 } });
  }

  requestReveal(agentId: AgentId, ancestors: readonly AgentId[]): void {
    const branchModes = { ...this.state.branchModes };
    for (const ancestor of ancestors) delete branchModes[ancestor];
    this.api.setState({ branchModes, revealRequest: { agentId, center: true, nonce: (this.state.revealRequest?.nonce ?? 0) + 1 } });
  }

  branchMode(agentId: AgentId): BranchMode {
    return this.state.branchModes[agentId] ?? "expanded";
  }

  pin(agentId: AgentId, point: Point): void {
    this.api.setState({ pinned: { ...this.state.pinned, [agentId]: point } });
  }

  openMenu(menu: CanvasMenu): void {
    this.api.setState({ menu });
  }

  closeMenu(): void {
    if (this.state.menu) this.api.setState({ menu: null });
  }

  startConnecting(agentId: AgentId): void {
    this.api.setState({ connectingFrom: agentId, menu: null });
  }

  stopConnecting(): void {
    if (this.state.connectingFrom) this.api.setState({ connectingFrom: null });
  }

  requestDelete(agentId: AgentId | null): void {
    this.api.setState({ pendingDelete: agentId, menu: null });
  }

  addPulse(kind: ActionKind, from: AgentId, to: AgentId, lifetimeMs: number): void {
    this.sequence += 1;
    const pulse: Pulse = { id: `pulse-${this.sequence}`, kind, from, to, startedAt: performance.now() };
    this.api.setState({ pulses: [...this.state.pulses, pulse] });
    this.schedule(lifetimeMs, () => {
      this.api.setState({ pulses: this.state.pulses.filter((candidate) => candidate.id !== pulse.id) });
    });
  }

  depart(agents: readonly Agent[], lifetimeMs: number): void {
    if (agents.length === 0) return;
    const departing = { ...this.state.departing };
    for (const agent of agents) departing[agent.id] = agent;
    const ids = new Set(agents.map((agent) => agent.id));
    const selected = this.state.selectedAgentId;
    const focused = this.state.focusedAgentId;
    this.api.setState({
      departing,
      selectedAgentId: selected && ids.has(selected) ? null : selected,
      focusedAgentId: focused && ids.has(focused) ? null : focused,
      highlightedAgentId: null,
      pendingDelete: null,
    });
    this.schedule(lifetimeMs, () => {
      const next = { ...this.state.departing };
      for (const id of ids) delete next[id];
      this.api.setState({ departing: next });
    });
  }

  toast(text: string, tone: Toast["tone"] = "neutral", lifetimeMs = 3600): void {
    this.sequence += 1;
    const toast: Toast = { id: `toast-${this.sequence}`, text, tone };
    this.api.setState({ toasts: [...this.state.toasts.slice(-2), toast] });
    this.schedule(lifetimeMs, () => this.dismissToast(toast.id));
  }

  dismissToast(id: string): void {
    this.api.setState({ toasts: this.state.toasts.filter((toast) => toast.id !== id) });
  }

  announce(text: string): void {
    this.sequence += 1;
    this.api.setState({ announcement: { id: this.sequence, text } });
  }

  dispose(): void {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
  }

  private schedule(delayMs: number, task: () => void): void {
    const handle = setTimeout(() => {
      this.timers.delete(handle);
      task();
    }, delayMs);
    this.timers.add(handle);
  }
}

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
