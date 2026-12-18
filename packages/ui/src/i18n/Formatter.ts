export class Formatter {
  private readonly integer: Intl.NumberFormat;
  private readonly percent: Intl.NumberFormat;
  private readonly relative: Intl.RelativeTimeFormat;
  private readonly dateTime: Intl.DateTimeFormat;
  private readonly time: Intl.DateTimeFormat;
  private readonly units = new Map<string, Intl.NumberFormat>();
  private readonly compactFormat: Intl.NumberFormat;
  private readonly usdFormat: Intl.NumberFormat;
  private readonly centsFormat: Intl.NumberFormat;
  private readonly pointsFormat: Intl.NumberFormat;
  private readonly fineFormat: Intl.NumberFormat;

  constructor(readonly locale: string) {
    this.integer = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
    this.percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 });
    this.relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto", style: "short" });
    this.dateTime = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
    this.time = new Intl.DateTimeFormat(locale, { timeStyle: "short" });
    this.compactFormat = new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 });
    this.usdFormat = new Intl.NumberFormat(locale, { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
    this.centsFormat = new Intl.NumberFormat(locale, { style: "currency", currency: "USD", minimumFractionDigits: 3, maximumFractionDigits: 3 });
    this.pointsFormat = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
    this.fineFormat = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  }

  compact(value: number): string {
    return this.compactFormat.format(value);
  }

  usd(value: number): string {
    return this.usdFormat.format(value);
  }

  number(value: number): string {
    return this.integer.format(value);
  }

  money(value: number): string {
    const amount = Math.max(0, value);
    return amount > 0 && amount < 0.1 ? this.centsFormat.format(amount) : this.usdFormat.format(amount);
  }

  points(value: number): string {
    const amount = Math.max(0, value);
    const digits = amount > 0 && amount < 10 ? this.fineFormat : this.pointsFormat;
    return `${digits.format(amount)}%`;
  }

  tokens(value: number): string {
    const word = this.locale.startsWith("ru") ? "токенов" : "tokens";
    return `${this.compactFormat.format(Math.max(0, Math.round(value)))} ${word}`;
  }

  budget(value: number, unit: "usd" | "percent" | "tokens"): string {
    if (unit === "tokens") return this.tokens(value);
    return unit === "usd" ? this.money(value) : this.points(value);
  }

  fraction(value: number): string {
    return this.percent.format(Math.max(0, Math.min(1, value)));
  }

  relativeTime(at: number, now: number = Date.now()): string {
    const seconds = Math.round((at - now) / 1000);
    const abs = Math.abs(seconds);
    if (abs < 45) return this.relative.format(0, "second");
    if (abs < 3600) return this.relative.format(Math.round(seconds / 60), "minute");
    if (abs < 86_400) return this.relative.format(Math.round(seconds / 3600), "hour");
    return this.relative.format(Math.round(seconds / 86_400), "day");
  }

  absoluteTime(at: number): string {
    return this.dateTime.format(at);
  }

  clockTime(at: number): string {
    return this.time.format(at);
  }

  duration(ms: number): string {
    const seconds = Math.round(ms / 1000);
    if (seconds < 60) return this.unit("second", seconds);
    const minutes = Math.round(seconds / 60);
    if (minutes < 60) return this.unit("minute", minutes);
    return this.unit("hour", Math.round(minutes / 60));
  }

  list(items: readonly string[]): string {
    return new Intl.ListFormat(this.locale, { style: "long", type: "conjunction" }).format(items);
  }

  span(minutes: number): string {
    if (minutes < 60) return this.unit("minute", minutes);
    if (minutes < 1440) return this.unit("hour", Math.round((minutes / 60) * 10) / 10);
    return this.unit("day", Math.round((minutes / 1440) * 10) / 10);
  }

  bytes(size: number): string {
    if (size < 1024) return this.unit("byte", size);
    if (size < 1024 * 1024) return this.unit("kilobyte", Math.round(size / 1024));
    return this.unit("megabyte", Math.round((size / 1024 / 1024) * 10) / 10);
  }

  private unit(unit: string, value: number): string {
    let format = this.units.get(unit);
    if (!format) {
      format = new Intl.NumberFormat(this.locale, { style: "unit", unit, unitDisplay: "short", maximumFractionDigits: 1 });
      this.units.set(unit, format);
    }
    return format.format(value);
  }
}

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
