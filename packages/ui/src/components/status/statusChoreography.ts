import type { DOMKeyframesDefinition } from "motion";
import type { AgentState } from "../../data/types";

export interface StatusPhase {
  readonly bar: DOMKeyframesDefinition;
  readonly echo?: DOMKeyframesDefinition;
  readonly origin: string;
  readonly durationS: number;
  readonly repeat: boolean;
  readonly times?: readonly number[];
}

export const IDLE_POSE = { scaleX: 1, x: 0, y: 0, opacity: 1 } as const;

const FULL: Readonly<Record<AgentState, StatusPhase | null>> = {
  idle: null,
  thinking: {
    bar: { scaleX: [1, 0.4, 1] },
    origin: "50% 50%",
    durationS: 1.6,
    repeat: true,
  },
  usingTool: {
    bar: { scaleX: [1, 0.3, 0.3, 1], x: [0, -6, 6, 0] },
    origin: "50% 50%",
    durationS: 1.2,
    repeat: true,
    times: [0, 0.25, 0.75, 1],
  },
  waitingForYou: {
    bar: { opacity: [1, 0.35, 1] },
    origin: "50% 50%",
    durationS: 1.8,
    repeat: true,
  },
  delegating: {
    bar: { scaleX: [1, 0.55, 1] },
    echo: { y: [0, 0, 6], opacity: [0, 1, 0], scaleX: [0.5, 0.5, 0.5] },
    origin: "0% 50%",
    durationS: 1.4,
    repeat: true,
  },
  finishing: {
    bar: { scaleX: [1, 0.2, 1] },
    origin: "100% 50%",
    durationS: 1,
    repeat: true,
    times: [0, 0.75, 1],
  },
  done: {
    bar: { scaleX: [1, 1.5, 1] },
    origin: "0% 50%",
    durationS: 0.5,
    repeat: false,
  },
  error: {
    bar: { x: [0, -3, 3, -2, 2, 0] },
    origin: "50% 50%",
    durationS: 0.42,
    repeat: false,
  },
  overBudget: {
    bar: { scaleX: [1, 0.25, 0.25, 1] },
    origin: "0% 50%",
    durationS: 2.4,
    repeat: true,
    times: [0, 0.5, 0.8, 1],
  },
};

const SOFT_PULSE: StatusPhase = {
  bar: { opacity: [1, 0.5, 1] },
  origin: "50% 50%",
  durationS: 2,
  repeat: true,
};

const REDUCED: Readonly<Record<AgentState, StatusPhase | null>> = {
  idle: null,
  thinking: SOFT_PULSE,
  usingTool: SOFT_PULSE,
  waitingForYou: { ...SOFT_PULSE, bar: { opacity: [1, 0.4, 1] } },
  delegating: SOFT_PULSE,
  finishing: SOFT_PULSE,
  done: null,
  error: null,
  overBudget: null,
};

export function statusPhase(state: AgentState, reduced: boolean): StatusPhase | null {
  return (reduced ? REDUCED : FULL)[state];
}
