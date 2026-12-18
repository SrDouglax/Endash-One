import { ArrowDown, ArrowLeftRight, Check, MessageCircleQuestionMark, Plus, type LucideIcon } from "lucide-react";
import type { ActionKind } from "../data/types";

export type PulseShape = "circle" | "square" | "diamond" | "drop" | "ring";

export interface ActionStyle {
  readonly kind: ActionKind;
  readonly color: string;
  readonly icon: LucideIcon;
  readonly shape: PulseShape;
  readonly durationMs: number;
}

export const ACTION_STYLES: Readonly<Record<ActionKind, ActionStyle>> = {
  createAgent: {
    kind: "createAgent",
    color: "var(--ed-color-action-create)",
    icon: Plus,
    shape: "circle",
    durationMs: 900,
  },
  sendTask: {
    kind: "sendTask",
    color: "var(--ed-color-action-task)",
    icon: ArrowDown,
    shape: "square",
    durationMs: 780,
  },
  returnResult: {
    kind: "returnResult",
    color: "var(--ed-color-action-result)",
    icon: Check,
    shape: "diamond",
    durationMs: 820,
  },
  askParent: {
    kind: "askParent",
    color: "var(--ed-color-action-ask)",
    icon: MessageCircleQuestionMark,
    shape: "drop",
    durationMs: 1100,
  },
  consult: {
    kind: "consult",
    color: "var(--ed-color-action-consult)",
    icon: ArrowLeftRight,
    shape: "ring",
    durationMs: 1000,
  },
};

export const PULSE_TAIL_MS = 420;

export function pulseLifetime(kind: ActionKind): number {
  return ACTION_STYLES[kind].durationMs + PULSE_TAIL_MS;
}
