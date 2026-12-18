import type { UsageLimits, UsageStatus } from "@endash/protocol";
import type { ProviderUsage } from "../types";

type ProviderStatus = UsageStatus["providers"][number];

export class UsageMapper {
  static providers(entries: readonly ProviderStatus[], limits: UsageLimits | null): readonly ProviderUsage[] {
    return entries.map((entry) => ({
      provider: entry.provider,
      kind: entry.kind,
      windows: entry.windows.map((window) => ({
        id: window.id,
        percent: window.percent,
        minutes: window.minutes,
        resetAt: window.resetAt ? Date.parse(window.resetAt) : null,
        limit: limits?.plans.find((plan) => plan.provider === entry.provider && plan.window === window.id)?.percent ?? null,
      })),
      day: entry.day?.usd ?? null,
      month: entry.month?.usd ?? null,
      estimated: Boolean(entry.day?.estimated || entry.month?.estimated),
      turns: entry.turns,
      milliseconds: entry.milliseconds,
    }));
  }
}

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
