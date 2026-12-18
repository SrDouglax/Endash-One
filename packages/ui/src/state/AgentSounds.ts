import type { SoundCue, SoundSynth } from "../audio/SoundSynth";
import type { AgentState } from "../data/types";
import type { MotionPreference } from "../theme/MotionPreference";
import type { SoundPreference } from "../theme/SoundPreference";
import { statusAccentMs } from "../components/status/statusShapes";
import type { WorkspaceState, WorkspaceStore } from "./WorkspaceStore";

const ENTERING: Partial<Record<AgentState, SoundCue>> = {
  thinking: "think",
  usingTool: "tool",
  delegating: "delegate",
  finishing: "finish",
  done: "done",
  error: "error",
  overBudget: "drain",
};

interface Pending {
  readonly cue: SoundCue;
  readonly state: AgentState | null;
}

const SPACING: Record<SoundCue, number> = {
  send: 80,
  start: 160,
  think: 400,
  tool: 900,
  delegate: 200,
  approval: 400,
  finish: 300,
  done: 300,
  error: 400,
  drain: 600,
};

const BACKGROUND = new Set<SoundCue>(["approval", "done", "error", "drain"]);
const PER_SECOND = 4;
const TOOL_PER_AGENT_MS = 2500;
const RESTING = new Set<AgentState>(["idle", "done", "error", "overBudget"]);

export class AgentSounds {
  private states = new Map<string, AgentState>();
  private conversations = new Map<string, number>();
  private approvals = new Set<string>();
  private primed = false;
  private readonly lastPlayed = new Map<SoundCue, number>();
  private readonly toolTicks = new Map<string, number>();
  private recent: number[] = [];
  private detach: (() => void) | null = null;
  private readonly unlock = () => this.synth.unlock();

  constructor(
    private readonly workspace: WorkspaceStore,
    private readonly preference: SoundPreference,
    private readonly motion: MotionPreference,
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
    const cues = new Map<SoundCue, Pending>();
    for (const agent of Object.values(state.agents)) {
      const previous = this.states.get(agent.id);
      if (this.primed && previous !== agent.state) {
        const cue = ENTERING[agent.state];
        if (cue && this.allowed(agent.id, cue, previous)) cues.set(cue, { cue, state: agent.state });
      }
      this.states.set(agent.id, agent.state);
    }
    for (const [agentId, items] of Object.entries(state.conversation)) {
      const seen = this.conversations.get(agentId) ?? (this.primed ? 0 : items.length);
      if (this.primed) {
        for (const item of items.slice(seen)) {
          if (item.kind === "message" && item.counterpart?.kind === "user") cues.set("send", { cue: "send", state: null });
        }
      }
      this.conversations.set(agentId, items.length);
    }
    for (const approval of state.approvals) {
      if (this.primed && !this.approvals.has(approval.id)) cues.set("approval", { cue: "approval", state: "waitingForYou" });
    }
    this.approvals = new Set(state.approvals.map((approval) => approval.id));
    this.primed = true;
    for (const pending of cues.values()) this.schedule(pending);
  }

  private allowed(agentId: string, cue: SoundCue, previous: AgentState | undefined): boolean {
    if (cue === "think" && previous !== undefined && !RESTING.has(previous)) return false;
    if (cue !== "tool") return true;
    const now = performance.now();
    if (now - (this.toolTicks.get(agentId) ?? -Infinity) < TOOL_PER_AGENT_MS) return false;
    this.toolTicks.set(agentId, now);
    return true;
  }

  private schedule({ cue, state }: Pending): void {
    const delay = state && !this.motion.reduced ? Math.max(0, statusAccentMs(state) - this.synth.hitOffsetMs(cue)) : 0;
    if (delay === 0) this.play(cue);
    else window.setTimeout(() => this.play(cue), delay);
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
