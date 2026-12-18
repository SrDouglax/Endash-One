import { ArrowDown, ArrowLeftRight, ArrowUp, MessageCircleQuestionMark, Plus, type LucideIcon } from "lucide-react";
import type { ActionKind } from "../data/types";

export interface RopeMotion {
  displacement(s: number, t: number): number;
  drawn(t: number): number;
}

export interface ActionStyle {
  readonly kind: ActionKind;
  readonly color: string;
  readonly icon: LucideIcon;
  readonly durationMs: number;
  readonly motion: RopeMotion;
}

const TAU = Math.PI * 2;

function smoothstep(from: number, to: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

function easeOut(value: number): number {
  return 1 - (1 - Math.min(1, Math.max(0, value))) ** 3;
}

function easeInOut(value: number): number {
  const t = Math.min(1, Math.max(0, value));
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

function anchored(s: number): number {
  return Math.sqrt(Math.max(0, Math.sin(Math.PI * s)));
}

const whole = () => 1;

export const ACTION_STYLES: Readonly<Record<ActionKind, ActionStyle>> = {
  createAgent: {
    kind: "createAgent",
    color: "var(--ed-color-action-create)",
    icon: Plus,
    durationMs: 1100,
    motion: {
      drawn: (t) => easeOut(t / 0.45),
      displacement: (s, t) => {
        const tip = easeOut(t / 0.45);
        return 6 * (1 - smoothstep(0.55, 1, t)) * Math.sin(TAU * 2.5 * s) * Math.exp(-(((s - tip) / 0.14) ** 2));
      },
    },
  },
  sendTask: {
    kind: "sendTask",
    color: "var(--ed-color-action-task)",
    icon: ArrowDown,
    durationMs: 900,
    motion: {
      drawn: whole,
      displacement: (s, t) => {
        const crest = -0.15 + 1.3 * easeInOut(t);
        return 8 * anchored(s) * Math.exp(-(((s - crest) / 0.08) ** 2));
      },
    },
  },
  returnResult: {
    kind: "returnResult",
    color: "var(--ed-color-action-result)",
    icon: ArrowUp,
    durationMs: 1100,
    motion: {
      drawn: whole,
      displacement: (s, t) => {
        const crest = -0.2 + 1.4 * easeInOut(t);
        return 5 * anchored(s) * Math.sin(TAU * (5 * s - 2 * t)) * Math.exp(-(((s - crest) / 0.16) ** 2));
      },
    },
  },
  askParent: {
    kind: "askParent",
    color: "var(--ed-color-action-ask)",
    icon: MessageCircleQuestionMark,
    durationMs: 1200,
    motion: {
      drawn: whole,
      displacement: (s, t) => {
        const slack = 7 * Math.sin(Math.PI * Math.min(1, t / 0.3));
        const tug = -9 * (Math.exp(-(((t - 0.45) / 0.05) ** 2)) + 0.7 * Math.exp(-(((t - 0.68) / 0.05) ** 2)));
        return Math.sin(Math.PI * s) * (t < 0.3 ? slack : tug * (1 - smoothstep(0.75, 1, t)));
      },
    },
  },
  consult: {
    kind: "consult",
    color: "var(--ed-color-action-consult)",
    icon: ArrowLeftRight,
    durationMs: 1500,
    motion: {
      drawn: whole,
      displacement: (s, t) => {
        const crest = -0.15 + 1.3 * easeInOut(t);
        return 6 * anchored(s) * Math.sin(TAU * 2.5 * (s - crest)) * Math.exp(-(((s - crest) / 0.12) ** 2));
      },
    },
  },
};

export const PULSE_TAIL_MS = 300;

export function pulseLifetime(kind: ActionKind): number {
  return ACTION_STYLES[kind].durationMs + PULSE_TAIL_MS;
}

export function tintEnvelope(t: number): number {
  return smoothstep(0, 0.12, t) * (1 - smoothstep(0.72, 1, t));
}
