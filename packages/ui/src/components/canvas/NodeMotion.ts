import type { TargetAndTransition, Transition } from "motion/react";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import type { AgentId } from "../../data/types";
import type { LayoutResult, NodeBox } from "../../layout/TreeLayout";
import type { AgentGraph } from "../../state/AgentGraph";
import { EASE_IN, EASE_OUT, SETTLE, SNAP } from "../../motion/presets";
import type { CubicBezier } from "../../theme/tokens";

export type EntryKind = "arrive" | "spawn" | "unfold" | "appear" | "swap";

export interface Reach {
  readonly x: number;
  readonly y: number;
  readonly origin: string;
}

export interface NodeEntry {
  readonly kind: EntryKind;
  readonly reach: Reach | null;
  readonly delay: number;
}

export const ARRIVE: NodeEntry = { kind: "arrive", reach: null, delay: 0 };

const HEADER = 22;

export class RopeReach {
  static toward(box: NodeBox, parent: NodeBox | undefined, share: number, limit: number): Reach | null {
    if (!parent) return null;
    const head = Math.min(HEADER, box.height / 2);
    const shape = box.hangs ?? "fan";
    const attach =
      shape === "fan" ? { x: box.x + box.width / 2, y: box.y } : { x: box.x, y: box.y + head };
    const start =
      shape === "fan"
        ? { x: parent.x + parent.width / 2, y: parent.y + parent.height }
        : shape === "below"
          ? { x: parent.x + 16, y: parent.y + parent.height }
          : { x: parent.x + parent.width, y: parent.y + Math.min(HEADER, parent.height / 2) };
    const dx = start.x - attach.x;
    const dy = start.y - attach.y;
    const length = Math.hypot(dx, dy) || 1;
    const travel = Math.min(limit, length * share);
    return {
      x: Math.round((dx / length) * travel),
      y: Math.round((dy / length) * travel),
      origin: shape === "fan" ? "50% 0%" : `0px ${Math.round(head)}px`,
    };
  }
}

const UNFOLD_GAP = 0.03;
const UNFOLD_CAP = 0.12;
const UNFOLD_LEAD = 0.12;

export class EntryPlanner {
  static first(boxes: ReadonlyMap<AgentId, NodeBox>): ReadonlyMap<AgentId, NodeEntry> {
    return new Map([...boxes.keys()].map((id) => [id, ARRIVE]));
  }

  static next(
    before: ReadonlyMap<AgentId, NodeBox>,
    knownAgents: ReadonlySet<AgentId>,
    layout: LayoutResult,
    graph: AgentGraph,
    spawning: ReadonlySet<AgentId>,
  ): ReadonlyMap<AgentId, NodeEntry> {
    const plans = new Map<AgentId, NodeEntry>();
    let unfolded = 0;
    for (const [id, box] of layout.boxes) {
      if (before.has(id)) {
        plans.set(id, { kind: "swap", reach: null, delay: 0 });
        continue;
      }
      const parentId = graph.parent(id);
      const parent = parentId ? layout.boxes.get(parentId) : undefined;
      if (spawning.has(id)) {
        plans.set(id, { kind: "spawn", reach: RopeReach.toward(box, parent, 0.35, 56), delay: 0.36 });
      } else if (knownAgents.has(id)) {
        plans.set(id, { kind: "unfold", reach: RopeReach.toward(box, parent, 0.4, 48), delay: UNFOLD_LEAD + Math.min(UNFOLD_CAP, unfolded * UNFOLD_GAP) });
        unfolded += 1;
      } else {
        plans.set(id, { kind: "appear", reach: null, delay: 0 });
      }
    }
    return plans;
  }
}

export interface NodePose {
  readonly main: boolean;
  readonly entry: NodeEntry;
  readonly exit: Reach | null;
  readonly departing: boolean;
  readonly veiled: boolean;
  readonly pressed: boolean;
  readonly lifted: boolean;
  readonly settled: boolean;
  readonly arrivalDelay: number;
  readonly componentS: number;
  readonly easeOut: CubicBezier;
  readonly easeIn: CubicBezier;
}

const PRESS = { main: 0.992, agent: 0.98 };
const LIFT = { main: 1.008, agent: 1.025 };

export class NodeMotion {
  constructor(private readonly pose: NodePose) {}

  private get hidden(): TargetAndTransition {
    const { main, entry } = this.pose;
    const reach = entry.reach;
    if (entry.kind === "spawn" && reach) return { opacity: 0, scale: 0.5, x: reach.x, y: reach.y };
    if (entry.kind === "unfold" && reach) return { opacity: 0, scale: 0.82, x: reach.x, y: reach.y };
    if (entry.kind === "swap") return { opacity: 0, scale: 1, x: 0, y: 0 };
    return { opacity: 0, scale: main ? 0.86 : 0.92, x: 0, y: main ? 0 : -8 };
  }

  initial(): TargetAndTransition {
    return this.hidden;
  }

  animate(): TargetAndTransition {
    const { departing, exit, veiled, main, lifted, pressed } = this.pose;
    if (departing && exit) return { opacity: 0, scale: 0.82, x: exit.x, y: exit.y };
    if (departing) return { opacity: 0, scale: 0.92, x: 0, y: -8 };
    if (veiled) return { opacity: 0, scale: main ? 0.86 : 0.92, x: 0, y: main ? 0 : -8 };
    const scale = lifted ? LIFT[main ? "main" : "agent"] : pressed ? PRESS[main ? "main" : "agent"] : 1;
    return { opacity: 1, scale, x: 0, y: 0 };
  }

  transition(): Transition {
    const { departing, exit, veiled, settled, lifted, pressed, entry, main, componentS, easeOut, easeIn } = this.pose;
    if (departing && exit) return { duration: 0.2, ease: EASE_IN };
    if (departing) return { duration: 0.16, ease: [0.2, 0, 0.4, 1] };
    if (veiled) return { duration: componentS * 0.8, ease: easeIn };
    if (settled) {
      if (lifted) return { scale: SNAP, default: SNAP };
      if (pressed) return { scale: { duration: 0.09, ease: EASE_OUT }, default: SNAP };
      return { scale: SETTLE, default: SNAP };
    }
    const delay = entry.kind === "arrive" ? this.pose.arrivalDelay : entry.delay;
    if (entry.kind === "swap") return { duration: 0.14, ease: easeOut, delay };
    if (entry.kind === "spawn") return { opacity: { duration: 0.18, ease: easeOut, delay }, default: { ...SNAP, delay } };
    if (entry.kind === "unfold") return { opacity: { duration: 0.2, ease: easeOut, delay }, default: { ...SNAP, delay } };
    return { opacity: { duration: componentS, ease: easeOut, delay }, default: { ...(main ? SETTLE : SNAP), delay } };
  }

  origin(): string {
    const { departing, exit, settled, entry } = this.pose;
    if (departing && exit) return exit.origin;
    if (!settled && entry.reach) return entry.reach.origin;
    return "50% 50%";
  }
}

const CONTROL = "button, a, input, textarea, select, label, [contenteditable], [role='button'], [role='dialog'], [role='menu'], [role='listbox'], [role='combobox'], .nodrag";

const LANDING_MS = 450;

export function useLanding(dragging: boolean): boolean {
  const [landing, setLanding] = useState(false);
  const was = useRef(dragging);
  useEffect(() => {
    if (was.current && !dragging) {
      setLanding(true);
      const timer = setTimeout(() => setLanding(false), LANDING_MS);
      was.current = dragging;
      return () => clearTimeout(timer);
    }
    was.current = dragging;
    return undefined;
  }, [dragging]);
  return landing;
}

export function useNodePress(): { readonly pressed: boolean; readonly onPointerDown: (event: PointerEvent<HTMLElement>) => void } {
  const [pressed, setPressed] = useState(false);
  const releaseRef = useRef<(() => void) | null>(null);
  useEffect(() => () => releaseRef.current?.(), []);
  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || (event.target instanceof Element && event.target.closest(CONTROL))) return;
    setPressed(true);
    const release = () => {
      setPressed(false);
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
      releaseRef.current = null;
    };
    releaseRef.current?.();
    releaseRef.current = release;
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
  };
  return { pressed, onPointerDown };
}

