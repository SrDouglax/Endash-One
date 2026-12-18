import type { CreditPreset, Harness, LocalizedText, MessageParam, ModelOption } from "../types";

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

export const MOCK_CREDIT_PRESETS: readonly CreditPreset[] = [
  { id: "small", credits: 200 },
  { id: "medium", credits: 800 },
  { id: "large", credits: 2000 },
];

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
