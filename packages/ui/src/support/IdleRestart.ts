import type { AppUpdates } from "../data/AppUpdates";

const ACTIVITY = ["keydown", "pointerdown", "pointermove", "wheel"] as const;

export interface IdleRestartOptions {
  readonly hidden: () => boolean;
  readonly now?: () => number;
}

export class IdleRestart {
  static readonly QUIET_MS = 60_000;
  static readonly CHECK_MS = 5_000;

  private last: number;
  private done = false;
  private readonly now: () => number;

  constructor(
    private readonly updates: AppUpdates,
    private readonly options: IdleRestartOptions,
  ) {
    this.now = options.now ?? Date.now;
    this.last = this.now();
  }

  touch(): void {
    this.last = this.now();
  }

  tick(): boolean {
    if (this.done || this.updates.getSnapshot().status !== "ready") return false;
    if (!this.options.hidden() && this.now() - this.last < IdleRestart.QUIET_MS) return false;
    this.done = true;
    this.updates.restart();
    return true;
  }

  attach(target: Window): () => void {
    const touch = () => this.touch();
    for (const type of ACTIVITY) target.addEventListener(type, touch, { passive: true, capture: true });
    const timer = target.setInterval(() => this.tick(), IdleRestart.CHECK_MS);
    return () => {
      target.clearInterval(timer);
      for (const type of ACTIVITY) target.removeEventListener(type, touch, { capture: true });
    };
  }
}
