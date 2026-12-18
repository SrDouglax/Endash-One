import type { AgentState } from "../../data/types";
import { flatPoint, LINE, staticPose, statusShape, type LinePoint, type StatusShape } from "./statusShapes";

const SETTLE_MS = 160;
const RAMP_MS = 280;

type Phase =
  | { readonly kind: "settle"; readonly start: number; readonly from: readonly LinePoint[] }
  | { readonly kind: "ramp" | "run"; readonly start: number }
  | { readonly kind: "rest" };

function ease(value: number): number {
  return 1 - (1 - value) ** 3;
}

function mix(a: number, b: number, amount: number): number {
  return a + (b - a) * amount;
}

export class StatusLineAnimator {
  private points: LinePoint[];
  private shape: StatusShape | null = null;
  private phase: Phase = { kind: "rest" };
  private frame: number | null = null;
  private pulse: Animation | null = null;

  constructor(private readonly path: SVGPathElement) {
    this.points = this.flat();
    this.render();
  }

  show(state: AgentState, reduced: boolean): void {
    this.cancel();
    if (reduced) {
      this.pose(state);
      return;
    }
    this.shape = statusShape(state);
    this.phase = { kind: "settle", start: performance.now(), from: this.points };
    this.path.style.willChange = "d";
    this.schedule();
  }

  dispose(): void {
    this.cancel();
  }

  private pose(state: AgentState): void {
    const pose = staticPose(state);
    this.shape = null;
    this.phase = { kind: "rest" };
    this.points = Array.from({ length: LINE.samples }, (_, index) => pose.point(index / (LINE.samples - 1)));
    this.render();
    if (pose.pulse && typeof this.path.animate === "function") {
      this.pulse = this.path.animate([{ opacity: 1 }, { opacity: 0.45 }, { opacity: 1 }], {
        duration: 2000,
        iterations: Infinity,
        easing: "ease-in-out",
      });
    }
  }

  private cancel(): void {
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
    this.pulse?.cancel();
    this.pulse = null;
    this.path.style.willChange = "";
  }

  private schedule(): void {
    this.frame = requestAnimationFrame((now) => this.tick(now));
  }

  private tick(now: number): void {
    this.frame = null;
    const phase = this.phase;
    const shape = this.shape;
    if (phase.kind === "settle") {
      const amount = ease(Math.min(1, (now - phase.start) / SETTLE_MS));
      const flat = this.flat();
      this.points = phase.from.map((point, index) => {
        const target = flat[index] ?? point;
        return { x: mix(point.x, target.x, amount), y: mix(point.y, target.y, amount) };
      });
      if (amount >= 1) this.phase = shape ? { kind: "ramp", start: now } : { kind: "rest" };
    } else if (shape && (phase.kind === "ramp" || phase.kind === "run")) {
      const elapsed = now - phase.start;
      const progress = shape.loop ? (elapsed / shape.periodMs) % 1 : Math.min(1, elapsed / shape.periodMs);
      const amount = shape.loop ? ease(Math.min(1, elapsed / RAMP_MS)) : 1;
      this.points = this.sample(shape, progress, amount);
      if (phase.kind === "ramp" && amount >= 1) this.phase = { kind: "run", start: phase.start };
      if (!shape.loop && progress >= 1) {
        if (!shape.hold) this.points = this.flat();
        this.phase = { kind: "rest" };
      }
    }
    this.render();
    if (this.phase.kind === "rest") this.path.style.willChange = "";
    else this.schedule();
  }

  private sample(shape: StatusShape, progress: number, amount: number): LinePoint[] {
    const result: LinePoint[] = [];
    for (let index = 0; index < LINE.samples; index += 1) {
      const u = index / (LINE.samples - 1);
      const flat = flatPoint(u);
      const point = shape.point(u, progress);
      result.push({ x: mix(flat.x, point.x, amount), y: mix(flat.y, point.y, amount) });
    }
    return result;
  }

  private flat(): LinePoint[] {
    return Array.from({ length: LINE.samples }, (_, index) => flatPoint(index / (LINE.samples - 1)));
  }

  private render(): void {
    const [first, ...rest] = this.points;
    if (!first) return;
    let d = `M${first.x.toFixed(2)} ${first.y.toFixed(2)}`;
    for (let index = 0; index < rest.length - 1; index += 1) {
      const current = rest[index];
      const next = rest[index + 1];
      if (!current || !next) continue;
      d += ` Q${current.x.toFixed(2)} ${current.y.toFixed(2)} ${((current.x + next.x) / 2).toFixed(2)} ${((current.y + next.y) / 2).toFixed(2)}`;
    }
    const last = rest[rest.length - 1];
    if (last) d += ` L${last.x.toFixed(2)} ${last.y.toFixed(2)}`;
    this.path.setAttribute("d", d);
  }
}
