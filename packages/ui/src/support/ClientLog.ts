type Level = "error" | "warn";

export class ClientLog {
  private static current: ClientLog | null = null;
  private readonly lines: string[] = [];

  static install(): ClientLog {
    if (ClientLog.current) return ClientLog.current;
    const log = new ClientLog();
    log.attach();
    ClientLog.current = log;
    return log;
  }

  private constructor(private readonly limit = 200) {}

  text(): string {
    return this.lines.join("\n");
  }

  private attach(): void {
    if (typeof window === "undefined") return;
    for (const level of ["error", "warn"] as const) {
      const original = console[level].bind(console);
      console[level] = (...args: unknown[]) => {
        this.record(level, args);
        original(...args);
      };
    }
    window.addEventListener("error", (event) => this.record("error", [event.error ?? event.message]));
    window.addEventListener("unhandledrejection", (event) => this.record("error", ["Unhandled rejection", event.reason]));
  }

  private record(level: Level, args: readonly unknown[]): void {
    const message = args.map((value) => ClientLog.describe(value)).join(" ").slice(0, 2000);
    this.lines.push(`${new Date().toISOString()} ${level} ${message}`);
    if (this.lines.length > this.limit) this.lines.splice(0, this.lines.length - this.limit);
  }

  private static describe(value: unknown): string {
    if (value instanceof Error) return `${value.name}: ${value.message}${value.stack ? `\n${value.stack}` : ""}`;
    if (typeof value === "string") return value;
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
}
