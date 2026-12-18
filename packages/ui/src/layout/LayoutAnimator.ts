import type { AgentId } from "../data/types";
import type { Point } from "../state/ViewStore";
import { Observable } from "../support/Observable";

interface Track {
  readonly from: Point;
  readonly to: Point;
  readonly start: number;
}

export interface LayoutFrame {
  readonly positions: ReadonlyMap<AgentId, Point>;
  readonly animating: ReadonlySet<AgentId>;
}

export interface UpdateOptions {
  readonly animate: boolean;
  readonly immediate?: ReadonlySet<AgentId>;
}

export class LayoutAnimator extends Observable {
  private readonly displayed = new Map<AgentId, Point>();
  private readonly tracks = new Map<AgentId, Track>();
  private frameHandle: number | null = null;
  private frame: LayoutFrame = { positions: new Map(), animating: new Set() };

  constructor(
    private readonly durationMs: number,
    private readonly ease: (progress: number) => number,
  ) {
    super();
  }

  readonly getSnapshot = (): LayoutFrame => this.frame;

  update(targets: ReadonlyMap<AgentId, Point>, options: UpdateOptions): void {
    const now = performance.now();
    for (const id of [...this.displayed.keys()]) {
      if (!targets.has(id)) {
        this.displayed.delete(id);
        this.tracks.delete(id);
      }
    }
    for (const [id, target] of targets) {
      const current = this.displayed.get(id);
      const immediate = !options.animate || !current || this.hidden() || options.immediate?.has(id);
      if (immediate) {
        this.displayed.set(id, target);
        this.tracks.delete(id);
        continue;
      }
      const existing = this.tracks.get(id);
      if (existing && existing.to.x === target.x && existing.to.y === target.y) continue;
      if (!existing && current.x === target.x && current.y === target.y) continue;
      this.tracks.set(id, { from: current, to: target, start: now });
    }
    this.publish();
    if (this.tracks.size > 0) this.schedule();
  }

  place(id: AgentId, point: Point): void {
    this.displayed.set(id, point);
    this.tracks.delete(id);
    this.publish();
  }

  dispose(): void {
    if (this.frameHandle !== null) cancelAnimationFrame(this.frameHandle);
    this.frameHandle = null;
  }

  private hidden(): boolean {
    return typeof document !== "undefined" && document.visibilityState === "hidden";
  }

  private schedule(): void {
    if (this.frameHandle !== null) return;
    this.frameHandle = requestAnimationFrame((time) => this.tick(time));
  }

  private tick(time: number): void {
    this.frameHandle = null;
    for (const [id, track] of this.tracks) {
      const progress = Math.min(1, Math.max(0, (time - track.start) / this.durationMs));
      const eased = this.ease(progress);
      this.displayed.set(id, {
        x: track.from.x + (track.to.x - track.from.x) * eased,
        y: track.from.y + (track.to.y - track.from.y) * eased,
      });
      if (progress >= 1) this.tracks.delete(id);
    }
    this.publish();
    if (this.tracks.size > 0) this.schedule();
  }

  private publish(): void {
    this.frame = { positions: new Map(this.displayed), animating: new Set(this.tracks.keys()) };
    this.notify();
  }
}
