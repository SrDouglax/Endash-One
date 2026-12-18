export type Cancel = () => void;

export class MockClock {
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private readonly intervals = new Set<ReturnType<typeof setInterval>>();

  constructor(private readonly speed: number = 1) {}

  now(): number {
    return Date.now();
  }

  after(delayMs: number, task: () => void): Cancel {
    const handle = setTimeout(() => {
      this.timers.delete(handle);
      task();
    }, delayMs / this.speed);
    this.timers.add(handle);
    return () => {
      clearTimeout(handle);
      this.timers.delete(handle);
    };
  }

  every(periodMs: number, task: () => void): Cancel {
    const handle = setInterval(task, periodMs / this.speed);
    this.intervals.add(handle);
    return () => {
      clearInterval(handle);
      this.intervals.delete(handle);
    };
  }

  dispose(): void {
    for (const handle of this.timers) clearTimeout(handle);
    for (const handle of this.intervals) clearInterval(handle);
    this.timers.clear();
    this.intervals.clear();
  }
}

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
