import { ACTION_STYLES } from "../actions/actionCatalog";
import type { SoundCue, SoundSynth } from "../audio/SoundSynth";
import { statusAccentMs } from "../components/status/statusShapes";
import type { AgentState } from "../data/types";
import type { LayoutAnimator } from "../layout/LayoutAnimator";
import type { MotionPreference } from "../theme/MotionPreference";
import type { SoundPreference } from "../theme/SoundPreference";
import type { Pulse, ViewStore } from "./ViewStore";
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

const SPACING: Record<SoundCue, number> = {
  send: 80, think: 400, tool: 900, delegate: 200, task: 200, result: 300,
  ask: 400, question: 250, answer: 250, approval: 400, approved: 200, denied: 200,
  finish: 300, done: 300, error: 400, drain: 600, stop: 200,
};

const BACKGROUND = new Set<SoundCue>(["approval", "done", "error", "drain"]);
const RESTING = new Set<AgentState>(["idle", "done", "error", "overBudget"]);
const PER_SECOND = 4;
const TOOL_PER_AGENT_MS = 2500;

interface Strike {
  readonly cue: SoundCue;
  readonly agentId: string;
  readonly at: number;
  readonly state?: AgentState;
  readonly pulse?: Pulse;
  readonly approvalId?: string;
  timer?: number;
}

export class AgentSounds {
  private readonly lastPlayed = new Map<SoundCue, number>();
  private readonly toolTicks = new Map<string, number>();
  private readonly pending = new Set<Strike>();
  private recent: number[] = [];
  private detach: (() => void) | null = null;
  private readonly unlock = () => {
    if (this.preference.enabled) this.synth.unlock();
  };

  constructor(
    private readonly workspace: WorkspaceStore,
    private readonly preference: SoundPreference,
    private readonly motion: MotionPreference,
    private readonly synth: SoundSynth,
    private readonly view: ViewStore,
    private readonly animator: LayoutAnimator,
  ) {}

  start(): void {
    this.stop();
    const workspace = this.workspace.api.subscribe((state, previous) => this.sync(state, previous));
    const view = this.view.api.subscribe(({ pulses }, previous) => {
      if (pulses.length <= previous.pulses.length) return;
      for (const pulse of pulses.slice(previous.pulses.length)) this.rope(pulse);
    });
    const mute = this.preference.subscribe(() => {
      if (!this.preference.enabled) this.clear();
    });
    this.detach = () => {
      workspace();
      view();
      mute();
    };
    if (typeof window === "undefined") return;
    window.addEventListener("pointerdown", this.unlock, { capture: true });
    window.addEventListener("keydown", this.unlock, { capture: true });
  }

  stop(): void {
    this.detach?.();
    this.detach = null;
    this.clear();
    this.toolTicks.clear();
    this.lastPlayed.clear();
    this.recent = [];
    if (typeof window === "undefined") return;
    window.removeEventListener("pointerdown", this.unlock, { capture: true });
    window.removeEventListener("keydown", this.unlock, { capture: true });
  }

  private clear(): void {
    for (const strike of this.pending) window.clearTimeout(strike.timer);
    this.pending.clear();
    this.synth.silence();
  }

  private cancel(agentId: string, cue?: SoundCue): void {
    for (const strike of this.pending) {
      if (strike.agentId !== agentId || (cue && strike.cue !== cue)) continue;
      window.clearTimeout(strike.timer);
      this.pending.delete(strike);
    }
  }

  private sync(state: WorkspaceState, previous: WorkspaceState): void {
    if (state.status !== "ready" || previous.status !== "ready" || state.sequence <= previous.sequence) return;
    const now = performance.now();
    if (state.agents !== previous.agents) {
      for (const agent of Object.values(state.agents)) {
        const before = previous.agents[agent.id]?.state;
        if (before === agent.state) continue;
        const cue = ENTERING[agent.state];
        if (!cue || (cue === "think" && before && !RESTING.has(before))) continue;
        if (cue === "think" && this.view.state.pulses.some((pulse) =>
          pulse.to === agent.id && (pulse.kind === "createAgent" || pulse.kind === "sendTask") && now - pulse.startedAt < 300
        )) continue;
        if (cue === "tool") {
          if (now - (this.toolTicks.get(agent.id) ?? -Infinity) < TOOL_PER_AGENT_MS) continue;
          this.toolTicks.set(agent.id, now);
        }
        this.queue({ cue, agentId: agent.id, state: agent.state, at: now + statusAccentMs(agent.state) });
      }
      if (state.agentOrder !== previous.agentOrder) {
        for (const id of previous.agentOrder) {
          if (state.agents[id]) continue;
          this.toolTicks.delete(id);
          this.cancel(id);
        }
      }
    }
    if (state.conversation !== previous.conversation) {
      for (const [agentId, items] of Object.entries(state.conversation)) {
        const item = items.at(-1);
        if (!item || item === previous.conversation[agentId]?.at(-1) || item.counterpart?.kind !== "user") continue;
        if (item.direction !== "received") continue;
        if (item.kind === "stopped") this.cancel(agentId);
        if (item.kind === "stopped" || item.kind === "approved" || item.kind === "denied" || item.kind === "message") {
          const cue = item.kind === "stopped" ? "stop" : item.kind === "message" ? "send" : item.kind;
          this.queue({ cue, agentId, at: now });
        }
      }
    }
    if (state.approvals !== previous.approvals) {
      for (const approval of state.approvals) {
        if (previous.approvals.some((old) => old.id === approval.id)) continue;
        this.queue({ cue: "approval", agentId: approval.agentId, approvalId: approval.id, at: now + statusAccentMs("waitingForYou") });
      }
    }
  }

  private rope(pulse: Pulse): void {
    const { from, to, kind, startedAt } = pulse;
    const duration = ACTION_STYLES[kind].durationMs;
    const at = startedAt + duration * (kind === "createAgent" || kind === "askParent" ? 0.45 : 0.5);
    if (kind === "createAgent") {
      this.cancel(from, "delegate");
      this.cancel(to, "think");
      this.queue({ cue: "delegate", agentId: to, pulse, at });
      return;
    }
    if (kind === "sendTask") {
      if (this.view.state.pulses.some((p) => p.kind === "createAgent" && p.to === to && startedAt - p.startedAt < 250)) return;
      this.cancel(to, "think");
      this.queue({ cue: "task", agentId: to, pulse, at });
      return;
    }
    if (kind === "returnResult") {
      if (this.audible("result")) this.cancel(from, "done");
      this.queue({ cue: "result", agentId: from, pulse, at });
      return;
    }
    const cue = kind === "askParent" ? "ask" : pulse.answer ? "answer" : "question";
    this.queue({ cue, agentId: from, pulse, at });
  }

  private queue(strike: Strike): void {
    if (!this.audible(strike.cue)) return;
    this.pending.add(strike);
    const at = this.motion.reduced ? performance.now() : strike.at;
    void this.synth.prepare(strike.cue).then((take) => {
      if (!take || !this.pending.has(strike)) {
        this.pending.delete(strike);
        return;
      }
      const play = () => {
        if (!this.pending.delete(strike) || !this.current(strike)) return;
        const now = performance.now();
        if (now - (this.lastPlayed.get(strike.cue) ?? -Infinity) < SPACING[strike.cue]) return;
        this.recent = this.recent.filter((time) => now - time < 1000);
        const limit = BACKGROUND.has(strike.cue) ? PER_SECOND : PER_SECOND - 1;
        if (this.recent.length >= limit && strike.cue !== "approval") return;
        this.lastPlayed.set(strike.cue, now);
        this.recent.push(now);
        take.strike(at, this.mirror(strike.pulse));
      };
      const delay = at - performance.now() - take.lead - 20;
      if (delay > 0) strike.timer = window.setTimeout(play, delay);
      else play();
    });
  }

  private audible(cue: SoundCue): boolean {
    return this.preference.enabled && (typeof document === "undefined" || !document.hidden || BACKGROUND.has(cue));
  }

  private current({ cue, agentId, state, approvalId }: Strike): boolean {
    const workspace = this.workspace.state;
    if (!this.audible(cue) || workspace.status !== "ready") return false;
    if (approvalId) return workspace.approvals.some((approval) => approval.id === approvalId);
    if (state && workspace.agents[agentId]?.state !== state) return false;
    if (cue === "done" && this.audible("result") && this.view.state.pulses.some((p) => p.kind === "returnResult" && p.from === agentId)) return false;
    return true;
  }

  private mirror(pulse?: Pulse): boolean {
    if (pulse?.kind !== "consult") return false;
    const { positions } = this.animator.getSnapshot();
    const from = positions.get(pulse.from);
    const to = positions.get(pulse.to);
    if (!from || !to || from.x === to.x) return false;
    return (from.x > to.x) !== !!pulse.answer;
  }
}

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
