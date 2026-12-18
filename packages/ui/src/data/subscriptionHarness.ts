import type { HarnessId } from "./types";

const SUBSCRIPTIONS: ReadonlySet<HarnessId> = new Set<HarnessId>(["claudeCode", "codex", "geminiCli"]);

export function isSubscriptionHarness(id: HarnessId | null | undefined): boolean {
  return id !== null && id !== undefined && SUBSCRIPTIONS.has(id);
}
