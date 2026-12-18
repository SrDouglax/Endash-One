import type { BudgetPresets, Harness, LocalizedText, MessageParam, ModelOption, UsageOverview } from "../types";
import { DEFAULT_PRESETS } from "../types";

export const say = (key: string, params?: Record<string, MessageParam>): LocalizedText =>
  params ? { key: `core.${key}`, params } : { key: `core.${key}` };

export const CLAUDE_CODE: Harness = {
  id: "claudeCode",
  name: "Claude Code",
  degraded: [say("harness.compactionClaudeCode"), say("harness.creditFromCost"), say("harness.permissionsClaudeCode")],
};

export const CODEX: Harness = {
  id: "codex",
  name: "Codex",
  degraded: [say("harness.compactionCodex"), say("harness.creditFromTokens"), say("harness.permissionsCodex")],
};

export const MOCK_MODELS: readonly ModelOption[] = [
  { model: { id: "claude-opus-4-5", name: "Claude Opus 4.5", provider: "anthropic" }, harness: null },
  { model: { id: "claude-sonnet-4-5-cc", name: "Claude Sonnet 4.5", provider: "anthropic" }, harness: CLAUDE_CODE },
  { model: { id: "claude-haiku-4-5", name: "Claude Haiku 4.5", provider: "anthropic" }, harness: null },
  { model: { id: "gpt-5-codex", name: "GPT-5 Codex", provider: "openai" }, harness: CODEX },
  { model: { id: "gpt-5-mini", name: "GPT-5 mini", provider: "openai" }, harness: null },
  { model: { id: "gemini-2-5-pro", name: "Gemini 2.5 Pro", provider: "google" }, harness: null },
  { model: { id: "deepseek-v3", name: "DeepSeek V3", provider: "openrouter" }, harness: null },
];

export const MOCK_PRESETS: BudgetPresets = DEFAULT_PRESETS;

const HOUR = 3_600_000;

export const MOCK_USAGE: UsageOverview = {
  providers: [
    {
      provider: "claude-code",
      kind: "plan",
      windows: [
        { id: "five_hour", percent: 34, minutes: 300, resetAt: Date.now() + 2.2 * HOUR, limit: null },
        { id: "seven_day", percent: 12, minutes: 10_080, resetAt: Date.now() + 98 * HOUR, limit: null },
        { id: "seven_day_sonnet", percent: 21, minutes: 10_080, resetAt: Date.now() + 98 * HOUR, limit: null },
      ],
      day: null,
      month: null,
      estimated: false,
      turns: 48,
      milliseconds: 41 * 60_000,
    },
    {
      provider: "codex",
      kind: "plan",
      windows: [
        { id: "primary", percent: 18, minutes: 300, resetAt: Date.now() + 3.4 * HOUR, limit: null },
        { id: "secondary", percent: 41, minutes: 10_080, resetAt: Date.now() + 61 * HOUR, limit: null },
      ],
      day: null,
      month: null,
      estimated: false,
      turns: 21,
      milliseconds: 17 * 60_000,
    },
    { provider: "opencode", kind: "plan", windows: [], day: null, month: null, estimated: false, turns: 0, milliseconds: 0 },
    { provider: "antigravity", kind: "plan", windows: [], day: null, month: null, estimated: false, turns: 3, milliseconds: 4 * 60_000 },
    { provider: "anthropic", kind: "api", windows: [], day: 1.84, month: 23.1, estimated: false, turns: 64, milliseconds: 52 * 60_000 },
    { provider: "openai", kind: "api", windows: [], day: 0.42, month: 6.75, estimated: true, turns: 12, milliseconds: 9 * 60_000 },
  ],
  presets: DEFAULT_PRESETS,
  usdDay: null,
  usdMonth: null,
  paused: false,
};

export const MOCK_TOOL_ACTIVITIES: readonly LocalizedText[] = [
  say("activity.runningTests"),
  say("activity.readingModule"),
  say("activity.editingFile", { file: "summary.tsx" }),
  say("activity.searching"),
  say("activity.runningCommand", { command: "pnpm build" }),
  say("activity.reviewingDiff"),
  say("activity.readingFile", { file: "package.json" }),
  say("activity.checkingTypes"),
];

export const MOCK_THINKING_ACTIVITIES: readonly LocalizedText[] = [
  say("activity.planning"),
  say("activity.readingTask"),
  say("activity.weighing"),
  say("activity.reviewing"),
];

export const MOCK_RESULTS: readonly string[] = [
  "Finished. The checkout summary now shows taxes and shipping, and the build passes.",
  "Done. I updated three files and left notes on the edge cases I found.",
  "Finished the review. Two small fixes are ready for you to approve.",
  "Done. Everything passes locally and the diff is ready to merge.",
  "Finished the checkout fix.\n\n**What changed**\n\n- Taxes now come from `TaxTable`, not the cart total\n- Shipping is rounded once, at the end\n- Added a note in [the docs](https://example.com/checkout)\n\n```ts\nconst total = subtotal + tax + shipping;\n```\n\nReady for review.",
];

export const MOCK_QUESTIONS: readonly string[] = [
  "Should I keep the old endpoint working during the migration?",
  "Do you want the totals rounded per line or on the whole order?",
  "Can I add a dev dependency for the test runner?",
];

export const MOCK_CONSULTS: readonly string[] = [
  "Which fields does POST /checkout return now?",
  "Is the tax rate computed on your side or mine?",
  "Did the order schema change since this morning?",
];

export const MOCK_CONSULT_ANSWERS: readonly string[] = [
  "It returns subtotal, tax, shipping and total, all in cents.",
  "On my side. Send the address and I return the rate.",
  "Yes, orders now carry a currency field.",
];
