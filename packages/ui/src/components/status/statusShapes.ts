import type { AgentState } from "../../data/types";

export interface LinePoint {
  readonly x: number;
  readonly y: number;
}

export interface StatusShape {
  readonly periodMs: number;
  readonly loop: boolean;
  readonly hold: boolean;
  readonly accent: number;
  point(u: number, t: number): LinePoint;
}

export interface StaticPose {
  readonly pulse: boolean;
  point(u: number): LinePoint;
}

export const LINE = { left: 3, right: 21, middle: 6, samples: 25 } as const;
export const SETTLE_MS = 160;
export const RAMP_MS = 280;

const SPAN = LINE.right - LINE.left;
const TAU = Math.PI * 2;

function along(u: number, length = 1, anchor = 0): number {
  return LINE.left + anchor * SPAN * (1 - length) + u * SPAN * length;
}

function triangle(value: number): number {
  const wrapped = value - Math.floor(value);
  return 1 - 4 * Math.abs(wrapped - 0.5);
}

function smoothstep(from: number, to: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

const thinking: StatusShape = {
  periodMs: 1600,
  loop: true,
  hold: false,
  accent: 0.16,
  point: (u, t) => ({ x: along(u), y: LINE.middle + 2.6 * Math.sin(TAU * (1.5 * u - t)) * Math.sin(Math.PI * u) }),
};

const usingTool: StatusShape = {
  periodMs: 900,
  loop: true,
  hold: false,
  accent: 0.12,
  point: (u, t) => ({
    x: along(u, 0.8 + 0.08 * Math.sin(TAU * t)),
    y: LINE.middle + 2.2 * triangle(3 * u - t) * Math.sqrt(Math.sin(Math.PI * u)),
  }),
};

const waitingForYou: StatusShape = {
  periodMs: 2600,
  loop: true,
  hold: false,
  accent: 0.2,
  point: (u, t) => {
    const sway = Math.sin(TAU * t);
    return {
      x: along(u, 0.86, 0.5) + 0.9 * sway * Math.sin(Math.PI * u),
      y: LINE.middle + (1.8 + 0.8 * Math.cos(TAU * t)) * Math.sin(Math.PI * u),
    };
  },
};

const delegating: StatusShape = {
  periodMs: 1400,
  loop: true,
  hold: false,
  accent: 0.5,
  point: (u, t) => {
    const reach = smoothstep(0.5, 1, u);
    const drop = Math.sin(Math.PI * t) ** 2;
    return { x: along(u) - reach * 2.4 * drop, y: LINE.middle + reach * reach * 4.6 * drop };
  },
};

const finishing: StatusShape = {
  periodMs: 1100,
  loop: true,
  hold: false,
  accent: 0.5,
  point: (u, t) => {
    const swell = Math.sin(Math.PI * t);
    return {
      x: along(u, 1 - 0.18 * swell, 1),
      y: LINE.middle + 2.2 * swell * (1 - t) * Math.sin(TAU * (2 * u + 0.5 * t)) * Math.sin(Math.PI * u),
    };
  },
};

const done: StatusShape = {
  periodMs: 720,
  loop: false,
  hold: false,
  accent: 0.5,
  point: (u, t) => {
    const bend = u < 0.35 ? 2.6 * (u / 0.35) : 2.6 - 5.4 * ((u - 0.35) / 0.65);
    return { x: along(u, 1 - 0.2 * Math.sin(Math.PI * t), 0.5), y: LINE.middle + Math.sin(Math.PI * t) * bend };
  },
};

function kink(u: number): number {
  return -2.2 * Math.max(0, 1 - Math.abs(u - 0.5) / 0.22);
}

const error: StatusShape = {
  periodMs: 680,
  loop: false,
  hold: true,
  accent: 0.6,
  point: (u, t) => ({
    x: along(u),
    y: LINE.middle + 2.6 * (1 - t) ** 2 * triangle(5 * u + 3 * t) * Math.sin(Math.PI * u) + smoothstep(0.35, 1, t) * kink(u),
  }),
};

const overBudget: StatusShape = {
  periodMs: 2600,
  loop: true,
  hold: false,
  accent: 0.22,
  point: (u, t) => {
    const drain = Math.sin(Math.PI * t) ** 2;
    return { x: along(u, 1 - 0.62 * drain), y: LINE.middle + 1.6 * Math.sin(Math.PI * u) * drain };
  },
};

const SHAPES: Readonly<Record<AgentState, StatusShape | null>> = {
  idle: null,
  thinking,
  usingTool,
  waitingForYou,
  delegating,
  finishing,
  done,
  error,
  overBudget,
};

const flat = (length: number) => (u: number): LinePoint => ({ x: along(u, length), y: LINE.middle });

const POSES: Readonly<Record<AgentState, StaticPose>> = {
  idle: { pulse: false, point: flat(1) },
  thinking: { pulse: true, point: flat(1) },
  usingTool: { pulse: true, point: flat(0.8) },
  waitingForYou: { pulse: true, point: (u) => ({ x: along(u, 0.86, 0.5), y: LINE.middle + 2 * Math.sin(Math.PI * u) }) },
  delegating: { pulse: true, point: flat(1) },
  finishing: { pulse: true, point: flat(1) },
  done: { pulse: false, point: flat(1) },
  error: { pulse: false, point: (u) => ({ x: along(u), y: LINE.middle + kink(u) }) },
  overBudget: { pulse: false, point: flat(0.4) },
};

export function statusShape(state: AgentState): StatusShape | null {
  return SHAPES[state];
}

export function staticPose(state: AgentState): StaticPose {
  return POSES[state];
}

export function flatPoint(u: number, length = 1): LinePoint {
  return { x: along(u, length), y: LINE.middle };
}

export function statusAccentMs(state: AgentState): number {
  const shape = SHAPES[state];
  return shape ? SETTLE_MS + shape.periodMs * shape.accent : 0;
}
