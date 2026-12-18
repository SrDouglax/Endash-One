import { WorkspaceCommandError, type Unsubscribe } from "../AgentWorkspaceSource";
import type {
  CatalogModel,
  ProviderEntry,
  ProviderEvent,
  ProviderEventListener,
  ProviderSnapshot,
  ProviderSource,
} from "../ProviderSource";
import type { Harness, ModelOption } from "../types";
import { MockClock } from "./MockClock";
import { CLAUDE_CODE, CODEX, say } from "./mockCatalog";

export interface MockProviderOptions {
  readonly speed?: number;
}

const HOUR = 3_600_000;

const BASE_ENTRY = {
  version: null,
  latestVersion: null,
  account: null,
  keyHint: null,
  baseUrl: null,
  modelCount: 0,
  checkedAt: null,
  operation: null,
  message: null,
  executable: null,
  capabilities: { setup: false, login: false, key: false, baseUrl: false, executable: false },
} as const;

const HARNESS_MODELS: readonly CatalogModel[] = [
  { id: "claude-default-cc", name: "Claude Opus 4.5", entryId: "claude-code", provider: "anthropic", harness: "claudeCode", contextTokens: 200_000, capabilities: ["tools", "vision", "reasoning"], inputPerMillion: null, outputPerMillion: null, recommended: true },
  { id: "claude-opus-4-5-cc", name: "Claude Opus 4.5", entryId: "claude-code", provider: "anthropic", harness: "claudeCode", contextTokens: 200_000, capabilities: ["tools", "vision", "reasoning"], inputPerMillion: null, outputPerMillion: null },
  { id: "claude-sonnet-4-5-cc", name: "Claude Sonnet 4.5", entryId: "claude-code", provider: "anthropic", harness: "claudeCode", contextTokens: 1_000_000, capabilities: ["tools", "vision", "reasoning"], inputPerMillion: null, outputPerMillion: null },
  { id: "gpt-5-codex", name: "GPT-5 Codex", entryId: "codex", provider: "openai", harness: "codex", contextTokens: 400_000, capabilities: ["tools", "reasoning"], inputPerMillion: null, outputPerMillion: null },
  { id: "gpt-5-codex-mini", name: "GPT-5 Codex mini", entryId: "codex", provider: "openai", harness: "codex", contextTokens: 400_000, capabilities: ["tools", "reasoning"], inputPerMillion: null, outputPerMillion: null },
];

const API_MODELS: Readonly<Record<string, readonly CatalogModel[]>> = {
  openrouter: [
    { id: "deepseek-v3", name: "DeepSeek V3", entryId: "openrouter", provider: "deepseek", harness: null, contextTokens: 128_000, capabilities: ["tools"], inputPerMillion: 0.27, outputPerMillion: 1.1 },
    { id: "qwen3-coder", name: "Qwen3 Coder", entryId: "openrouter", provider: "qwen", harness: null, contextTokens: 262_000, capabilities: ["tools"], inputPerMillion: 0.4, outputPerMillion: 1.6 },
    { id: "llama-4-maverick", name: "Llama 4 Maverick", entryId: "openrouter", provider: "meta", harness: null, contextTokens: 1_000_000, capabilities: ["tools", "vision"], inputPerMillion: 0.2, outputPerMillion: 0.6 },
    { id: "mistral-large", name: "Mistral Large", entryId: "openrouter", provider: "mistral", harness: null, contextTokens: 128_000, capabilities: ["tools"], inputPerMillion: 2, outputPerMillion: 6 },
    { id: "grok-4", name: "Grok 4", entryId: "openrouter", provider: "xai", harness: null, contextTokens: 256_000, capabilities: ["tools", "vision", "reasoning"], inputPerMillion: 3, outputPerMillion: 15 },
  ],
  openai: [
    { id: "gpt-5", name: "GPT-5", entryId: "openai", provider: "openai", harness: null, contextTokens: 400_000, capabilities: ["tools", "vision", "reasoning"], inputPerMillion: 1.25, outputPerMillion: 10 },
    { id: "gpt-5-mini", name: "GPT-5 mini", entryId: "openai", provider: "openai", harness: null, contextTokens: 400_000, capabilities: ["tools", "vision", "reasoning"], inputPerMillion: 0.25, outputPerMillion: 2 },
    { id: "gpt-4-1", name: "GPT-4.1", entryId: "openai", provider: "openai", harness: null, contextTokens: 1_000_000, capabilities: ["tools", "vision"], inputPerMillion: 2, outputPerMillion: 8 },
  ],
  anthropic: [
    { id: "claude-opus-4-5", name: "Claude Opus 4.5", entryId: "anthropic", provider: "anthropic", harness: null, contextTokens: 200_000, capabilities: ["tools", "vision", "reasoning"], inputPerMillion: 5, outputPerMillion: 25 },
    { id: "claude-sonnet-4-5", name: "Claude Sonnet 4.5", entryId: "anthropic", provider: "anthropic", harness: null, contextTokens: 1_000_000, capabilities: ["tools", "vision", "reasoning"], inputPerMillion: 3, outputPerMillion: 15 },
    { id: "claude-haiku-4-5", name: "Claude Haiku 4.5", entryId: "anthropic", provider: "anthropic", harness: null, contextTokens: 200_000, capabilities: ["tools", "vision"], inputPerMillion: 1, outputPerMillion: 5 },
  ],
  google: [
    { id: "gemini-2-5-pro", name: "Gemini 2.5 Pro", entryId: "google", provider: "google", harness: null, contextTokens: 1_000_000, capabilities: ["tools", "vision", "reasoning", "audio"], inputPerMillion: 1.25, outputPerMillion: 10 },
    { id: "gemini-2-5-flash", name: "Gemini 2.5 Flash", entryId: "google", provider: "google", harness: null, contextTokens: 1_000_000, capabilities: ["tools", "vision", "audio"], inputPerMillion: 0.3, outputPerMillion: 2.5 },
  ],
  antigravity: [
    { id: "gemini-2-5-pro-agy", name: "Gemini 2.5 Pro", entryId: "antigravity", provider: "google", harness: "antigravity", contextTokens: 1_000_000, capabilities: ["tools", "vision", "reasoning"], inputPerMillion: null, outputPerMillion: null },
  ],
  opencode: [
    { id: "opencode-default", name: "OpenCode default model", entryId: "opencode", provider: "opencode", harness: "opencode", contextTokens: null, capabilities: ["tools"], inputPerMillion: null, outputPerMillion: null },
  ],
};

const ACP_HARNESSES: Readonly<Record<string, Harness>> = {
  antigravity: { id: "antigravity", name: "Antigravity CLI", degraded: [] },
  opencode: { id: "opencode", name: "OpenCode", degraded: [say("harness.compactionAcp", { name: "OpenCode" })] },
};

export class MockProviderSource implements ProviderSource {
  private readonly clock: MockClock;
  private readonly listeners = new Set<ProviderEventListener>();
  private readonly entries = new Map<string, ProviderEntry>();
  private models: CatalogModel[] = [];
  private refreshedAt: number;
  private refreshing = false;

  constructor(options: MockProviderOptions = {}) {
    this.clock = new MockClock(options.speed ?? 1);
    const now = this.clock.now();
    this.refreshedAt = now - 2 * HOUR;
    const seed: ProviderEntry[] = [
      { ...BASE_ENTRY, id: "claude-code", name: "Claude Code", kind: "subscription", brand: { kind: "harness", id: "claudeCode" }, health: "ready", version: "2.1.4", latestVersion: "2.1.4", account: say("account.subscription", { plan: "Max" }), checkedAt: now - 3 * 60_000 },
      { ...BASE_ENTRY, id: "codex", name: "Codex", kind: "subscription", brand: { kind: "harness", id: "codex" }, health: "needsUpdate", version: "0.61.0", latestVersion: "0.68.2", account: say("account.subscription", { plan: "ChatGPT Plus" }), checkedAt: now - 3 * 60_000 },
      { ...BASE_ENTRY, id: "antigravity", name: "Antigravity CLI", kind: "subscription", brand: { kind: "harness", id: "antigravity" }, health: "needsLogin", version: "1.2.0", latestVersion: "1.2.0", checkedAt: now - 3 * 60_000 },
      { ...BASE_ENTRY, id: "opencode", name: "OpenCode", kind: "acp", brand: { kind: "harness", id: "opencode" }, health: "notInstalled", latestVersion: "1.0.9", checkedAt: now - 3 * 60_000 },
      { ...BASE_ENTRY, id: "openrouter", name: "OpenRouter", kind: "apiKey", brand: { kind: "provider", id: "openrouter" }, health: "ready", keyHint: "8f2a", checkedAt: now - 3 * 60_000 },
      { ...BASE_ENTRY, id: "anthropic", name: "Anthropic", kind: "apiKey", brand: { kind: "company", id: "anthropic" }, health: "ready", keyHint: "a91e", checkedAt: now - 3 * 60_000 },
      { ...BASE_ENTRY, id: "openai", name: "OpenAI", kind: "apiKey", brand: { kind: "provider", id: "openai" }, health: "ready", keyHint: "c41d", checkedAt: now - 3 * 60_000 },
      { ...BASE_ENTRY, id: "google", name: "Google", kind: "apiKey", brand: { kind: "company", id: "google" }, health: "unreachable", keyHint: "77b0", checkedAt: now - 3 * 60_000, message: say("providerMessage.unreachable", { host: "generativelanguage.googleapis.com" }) },
      { ...BASE_ENTRY, id: "openai-compatible", name: "OpenAI compatible", label: { key: "providers.name.compatible", fallback: "OpenAI compatible" }, kind: "apiKey", brand: { kind: "generic" }, health: "needsKey" },
    ];
    for (const entry of seed) {
      const local = entry.kind !== "apiKey";
      this.entries.set(entry.id, {
        ...entry,
        capabilities: {
          setup: local,
          login: local,
          key: !local,
          baseUrl: entry.brand.kind === "generic",
          executable: false,
        },
      });
    }
    this.rebuildCatalog();
  }

  async loadProviders(): Promise<ProviderSnapshot> {
    await this.delay(160);
    return this.snapshot();
  }

  subscribe(listener: ProviderEventListener): Unsubscribe {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  dispose(): void {
    this.clock.dispose();
    this.listeners.clear();
  }

  modelOption(modelId: string): ModelOption | undefined {
    const model = this.models.find((candidate) => candidate.id === modelId);
    if (!model) return undefined;
    const harness =
      model.harness === "claudeCode"
        ? CLAUDE_CODE
        : model.harness === "codex"
          ? CODEX
          : model.harness
            ? (ACP_HARNESSES[model.harness] ?? null)
            : null;
    return { model: { id: model.id, name: model.name, provider: model.provider }, harness };
  }

  async detect(entryId?: string): Promise<void> {
    const targets = entryId ? [this.require(entryId)] : [...this.entries.values()];
    for (const entry of targets) this.patch(entry.id, { operation: "detecting" });
    await this.delay(1100);
    for (const entry of targets) {
      const current = this.require(entry.id);
      const recovered = current.health === "unreachable" ? "unreachable" : current.health;
      this.patch(entry.id, { operation: null, checkedAt: this.clock.now(), health: recovered });
    }
  }

  async install(entryId: string): Promise<void> {
    const entry = this.require(entryId);
    this.patch(entryId, { operation: "installing", message: null });
    await this.delay(2600);
    this.patch(entryId, {
      operation: null,
      version: entry.latestVersion,
      health: entry.kind === "acp" || entry.kind === "subscription" ? "needsLogin" : "ready",
      checkedAt: this.clock.now(),
    });
  }

  async update(entryId: string): Promise<void> {
    const entry = this.require(entryId);
    this.patch(entryId, { operation: "updating", message: null });
    await this.delay(2200);
    this.patch(entryId, { operation: null, version: entry.latestVersion, health: "ready", checkedAt: this.clock.now() });
    this.rebuildCatalog();
    this.emitCatalog();
  }

  async logIn(entryId: string): Promise<void> {
    this.patch(entryId, { operation: "loggingIn", message: null });
    await this.delay(2400);
    this.patch(entryId, {
      operation: null,
      health: "ready",
      account: say("account.signedIn"),
      checkedAt: this.clock.now(),
    });
    this.rebuildCatalog();
    this.emitCatalog();
  }

  async setApiKey(entryId: string, apiKey: string, baseUrl?: string): Promise<void> {
    const trimmed = apiKey.trim();
    if (trimmed.length < 8) throw new WorkspaceCommandError(say("commandError.keyTooShort"));
    this.patch(entryId, { operation: "verifyingKey", message: null, ...(baseUrl ? { baseUrl } : {}) });
    await this.delay(1400);
    this.patch(entryId, { operation: null, health: "ready", keyHint: trimmed.slice(-4), checkedAt: this.clock.now() });
    this.rebuildCatalog();
    this.emitCatalog();
  }

  async removeApiKey(entryId: string): Promise<void> {
    await this.delay(200);
    this.patch(entryId, { health: "needsKey", keyHint: null, message: null, checkedAt: this.clock.now() });
    this.rebuildCatalog();
    this.emitCatalog();
  }

  async configureExecutable(entryId: string, executable: string): Promise<void> {
    await this.delay(300);
    this.patch(entryId, { executable, health: "ready", checkedAt: this.clock.now() });
  }

  async refreshCatalog(): Promise<void> {
    if (this.refreshing) return;
    this.refreshing = true;
    this.emit({ type: "catalogRefreshing" });
    await this.delay(1500);
    this.refreshing = false;
    this.rebuildCatalog();
    this.emitCatalog();
  }

  private snapshot(): ProviderSnapshot {
    return {
      providers: [...this.entries.values()],
      models: this.models,
      catalogRefreshedAt: this.refreshedAt,
      catalogRefreshing: this.refreshing,
    };
  }

  private rebuildCatalog(): void {
    const ready = (id: string) => this.entries.get(id)?.health === "ready";
    const models: CatalogModel[] = [];
    for (const model of HARNESS_MODELS) {
      const health = this.entries.get(model.entryId)?.health;
      if (health === "ready" || health === "needsUpdate") models.push(model);
    }
    for (const [entryId, list] of Object.entries(API_MODELS)) {
      if (ready(entryId)) models.push(...list);
    }
    this.models = models;
    for (const entry of this.entries.values()) {
      const count = models.filter((model) => model.entryId === entry.id).length;
      if (entry.modelCount !== count) this.entries.set(entry.id, { ...entry, modelCount: count });
    }
  }

  private emitCatalog(): void {
    this.refreshedAt = this.clock.now();
    this.emit({ type: "catalogUpdated", models: this.models, refreshedAt: this.refreshedAt });
    for (const entry of this.entries.values()) this.emit({ type: "providerUpdated", provider: entry });
  }

  private patch(entryId: string, changes: Partial<ProviderEntry>): void {
    const entry = this.require(entryId);
    const next = { ...entry, ...changes };
    this.entries.set(entryId, next);
    this.emit({ type: "providerUpdated", provider: next });
  }

  private require(entryId: string): ProviderEntry {
    const entry = this.entries.get(entryId);
    if (!entry) throw new WorkspaceCommandError(say("commandError.providerMissing"));
    return entry;
  }

  private emit(event: ProviderEvent): void {
    for (const listener of this.listeners) listener(event);
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => this.clock.after(ms, resolve));
  }
}

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
