import type { SoundCue, SoundSynth } from "../audio/SoundSynth";
import type { AgentState } from "../data/types";
import type { SoundPreference } from "../theme/SoundPreference";
import type { WorkspaceState, WorkspaceStore } from "./WorkspaceStore";

const ENTERING: Partial<Record<AgentState, SoundCue>> = {
  thinking: "start",
  usingTool: "tool",
  delegating: "delegate",
  done: "done",
  error: "error",
  overBudget: "error",
};

const SPACING: Record<SoundCue, number> = {
  send: 80,
  start: 160,
  tool: 260,
  delegate: 200,
  approval: 400,
  done: 300,
  error: 400,
};

const BACKGROUND = new Set<SoundCue>(["approval", "done", "error"]);
const PER_SECOND = 5;

export class AgentSounds {
  private states = new Map<string, AgentState>();
  private conversations = new Map<string, number>();
  private approvals = new Set<string>();
  private primed = false;
  private readonly lastPlayed = new Map<SoundCue, number>();
  private recent: number[] = [];
  private detach: (() => void) | null = null;
  private readonly unlock = () => this.synth.unlock();

  constructor(
    private readonly workspace: WorkspaceStore,
    private readonly preference: SoundPreference,
    private readonly synth: SoundSynth,
  ) {}

  start(): void {
    this.stop();
    this.detach = this.workspace.api.subscribe((state) => this.sync(state));
    if (typeof window !== "undefined") window.addEventListener("pointerdown", this.unlock, { once: true, capture: true });
    this.sync(this.workspace.state);
  }

  stop(): void {
    this.detach?.();
    this.detach = null;
    if (typeof window !== "undefined") window.removeEventListener("pointerdown", this.unlock, { capture: true });
  }

  private sync(state: WorkspaceState): void {
    if (state.status !== "ready") return;
    const cues = new Set<SoundCue>();
    for (const agent of Object.values(state.agents)) {
      const previous = this.states.get(agent.id);
      if (this.primed && previous !== agent.state) {
        const cue = ENTERING[agent.state];
        if (cue && !(cue === "start" && previous === "usingTool")) cues.add(cue);
      }
      this.states.set(agent.id, agent.state);
    }
    for (const [agentId, items] of Object.entries(state.conversation)) {
      const seen = this.conversations.get(agentId) ?? (this.primed ? 0 : items.length);
      if (this.primed) {
        for (const item of items.slice(seen)) {
          if (item.kind === "message" && item.counterpart?.kind === "user") cues.add("send");
        }
      }
      this.conversations.set(agentId, items.length);
    }
    for (const approval of state.approvals) {
      if (this.primed && !this.approvals.has(approval.id)) cues.add("approval");
    }
    this.approvals = new Set(state.approvals.map((approval) => approval.id));
    this.primed = true;
    for (const cue of cues) this.play(cue);
  }

  private play(cue: SoundCue): void {
    if (!this.preference.enabled) return;
    if (typeof document !== "undefined" && document.hidden && !BACKGROUND.has(cue)) return;
    const now = performance.now();
    if (now - (this.lastPlayed.get(cue) ?? -Infinity) < SPACING[cue]) return;
    this.recent = this.recent.filter((time) => now - time < 1000);
    if (this.recent.length >= PER_SECOND && cue !== "approval") return;
    this.lastPlayed.set(cue, now);
    this.recent.push(now);
    this.synth.play(cue);
  }
}

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
