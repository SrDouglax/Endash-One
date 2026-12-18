import { ACTION_STYLES, tintEnvelope } from "../../actions/actionCatalog";
import type { ActionKind } from "../../data/types";

const BADGE_FLOOR = 0.4;

export interface PulseView {
  readonly id: string;
  readonly kind: ActionKind;
  readonly reverse: boolean;
  readonly startedAt: number;
  readonly answer?: boolean;
}

interface Sample {
  readonly x: number;
  readonly y: number;
  readonly nx: number;
  readonly ny: number;
}

export class RopeAnimator {
  private samples: Sample[] = [];
  private base = "";
  private pulses: readonly PulseView[] = [];
  private reduced = false;
  private frame: number | null = null;
  private badge: SVGGElement | null = null;
  private readonly firstSeen = new Map<string, number>();

  constructor(
    private readonly line: SVGPathElement,
    private readonly measure: SVGPathElement,
    private readonly badgeOffset = 0,
  ) {}

  setBadge(badge: SVGGElement | null): void {
    this.badge = badge;
    this.place();
  }

  setGeometry(path: string): void {
    this.base = path;
    this.resample();
    this.place();
    if (this.frame === null) this.line.setAttribute("d", path);
    else this.render(performance.now(), false);
  }

  play(pulses: readonly PulseView[], reduced: boolean): void {
    this.pulses = pulses;
    this.reduced = reduced;
    for (const id of [...this.firstSeen.keys()]) if (!pulses.some((pulse) => pulse.id === id)) this.firstSeen.delete(id);
    if (pulses.length === 0) return;
    if (pulses.some((pulse) => !this.firstSeen.has(pulse.id))) this.render(performance.now(), false);
    this.schedule();
  }

  dispose(): void {
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
  }

  private resample(): void {
    const total = this.measure.getTotalLength();
    const count = Math.max(24, Math.min(120, Math.round(total / 6)));
    const points: { x: number; y: number }[] = [];
    for (let index = 0; index <= count; index += 1) {
      const point = this.measure.getPointAtLength((index / count) * total);
      points.push({ x: point.x, y: point.y });
    }
    this.samples = points.map((point, index) => {
      const before = points[Math.max(0, index - 1)] ?? point;
      const after = points[Math.min(points.length - 1, index + 1)] ?? point;
      const dx = after.x - before.x;
      const dy = after.y - before.y;
      const length = Math.hypot(dx, dy) || 1;
      return { x: point.x, y: point.y, nx: -dy / length, ny: dx / length };
    });
  }

  private place(): void {
    if (!this.badge || this.samples.length === 0) return;
    const middle = this.samples[Math.floor(this.samples.length / 2)];
    if (!middle) return;
    this.badge.setAttribute("transform", `translate(${(middle.x + middle.nx * this.badgeOffset).toFixed(1)} ${(middle.y + middle.ny * this.badgeOffset).toFixed(1)})`);
  }

  private schedule(): void {
    if (this.frame !== null) return;
    this.frame = requestAnimationFrame((now) => this.tick(now));
  }

  private tick(now: number): void {
    this.frame = null;
    this.render(now, true);
  }

  private startOf(pulse: PulseView, now: number, live: boolean): number {
    if (pulse.kind !== "createAgent") return pulse.startedAt;
    const seen = this.firstSeen.get(pulse.id);
    if (seen !== undefined) return seen;
    if (!live) return now;
    const start = Math.max(pulse.startedAt, now - 16);
    this.firstSeen.set(pulse.id, start);
    return start;
  }

  private render(now: number, live: boolean): void {
    const active = this.pulses
      .map((pulse) => ({ pulse, t: (now - this.startOf(pulse, now, live)) / ACTION_STYLES[pulse.kind].durationMs }))
      .filter((entry) => entry.t >= 0 && entry.t < 1);
    if (active.length === 0) {
      if (live) this.rest();
      return;
    }
    const latest = active[active.length - 1];
    const tint = latest ? tintEnvelope(latest.t) : 0;
    if (this.badge) this.badge.style.opacity = Math.max(0, (tint - BADGE_FLOOR) / (1 - BADGE_FLOOR)).toFixed(3);
    if (!this.reduced) {
      const color = latest ? ACTION_STYLES[latest.pulse.kind].color : "";
      this.line.style.stroke = `color-mix(in srgb, ${color} ${(tint * 100).toFixed(0)}%, var(--ed-color-edge))`;
      this.line.style.strokeWidth = (1.5 + tint * 0.9).toFixed(2);
      this.line.setAttribute("d", this.shape(active));
    }
    this.schedule();
  }

  private shape(active: readonly { readonly pulse: PulseView; readonly t: number }[]): string {
    const count = this.samples.length;
    let drawn = 1;
    for (const { pulse, t } of active) drawn = Math.min(drawn, ACTION_STYLES[pulse.kind].motion.drawn(t));
    const last = Math.max(1, Math.round(drawn * (count - 1)));
    let d = "";
    for (let index = 0; index <= last && index < count; index += 1) {
      const sample = this.samples[index];
      if (!sample) continue;
      const along = index / (count - 1);
      let offset = 0;
      for (const { pulse, t } of active) {
        const s = pulse.reverse ? 1 - along : along;
        offset += ACTION_STYLES[pulse.kind].motion.displacement(s, t);
      }
      const x = sample.x + sample.nx * offset;
      const y = sample.y + sample.ny * offset;
      d += `${index === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
    }
    return d;
  }

  private rest(): void {
    this.line.setAttribute("d", this.base);
    this.line.style.stroke = "";
    this.line.style.strokeWidth = "";
    if (this.badge) this.badge.style.opacity = "0";
  }
}
