import type { CatalogModel as BackendModel, Notice, Result } from "@endash/protocol";
import type { CatalogModel, ModelCapability } from "../ProviderSource";
import type { Harness, HarnessId, LocalizedText, ModelOption, ProviderId } from "../types";
import type { BackendConnection } from "./BackendConnection";
import { noteNewer } from "./revisions";

export const PROVIDER_PREFIX = "endash.providers.";

export interface BackendProviderInfo {
  readonly id: string;
  readonly kind: "api" | "harness" | "plugin";
  readonly detected: boolean;
  readonly hasKey: boolean;
  readonly baseURL: string | null;
  readonly models: readonly string[];
  readonly limitations: readonly Notice[];
  readonly enforceableModes: readonly ("ask" | "read" | "folder" | "full")[];
  readonly attachmentTypes: readonly string[] | null;
  readonly canLogin: boolean;
}

const HARNESSES: Readonly<Record<string, { readonly id: HarnessId; readonly name: string; readonly provider: ProviderId }>> = {
  claude: { id: "claudeCode", name: "Claude Code", provider: "anthropic" },
  codex: { id: "codex", name: "Codex", provider: "openai" },
  antigravity: { id: "antigravity", name: "Antigravity CLI", provider: "google" },
  opencode: { id: "opencode", name: "OpenCode", provider: "opencode" },
  acp: { id: "acp", name: "ACP", provider: "generic" },
};

const DIRECT: Readonly<Record<string, ProviderId>> = {
  openai: "openai",
  anthropic: "anthropic",
  google: "google",
};

const MAKERS: readonly (readonly [string, ProviderId])[] = [
  ["anthropic/", "anthropic"],
  ["openai/", "openai"],
  ["google/", "google"],
  ["deepseek/", "deepseek"],
  ["mistralai/", "mistral"],
  ["x-ai/", "xai"],
  ["meta-llama/", "meta"],
  ["qwen/", "qwen"],
];

const CAPABILITIES: readonly (readonly [string, ModelCapability])[] = [
  ["tools", "tools"],
  ["image", "vision"],
  ["vision", "vision"],
  ["reasoning", "reasoning"],
  ["audio", "audio"],
];

const NAMES: Readonly<Record<string, string>> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  google: "Google AI Studio",
  openrouter: "OpenRouter",
  compatible: "OpenAI compatible",
  claude: "Claude Code",
  codex: "Codex",
  antigravity: "Antigravity CLI",
  opencode: "OpenCode",
  acp: "ACP agent",
};

export class ModelDirectory {
  private providers = new Map<string, BackendProviderInfo>();
  private catalog = new Map<string, BackendModel>();
  private loading: Promise<void> | null = null;

  constructor(private readonly connection: BackendConnection) {}

  load(force = false): Promise<void> {
    if (!this.loading || force) {
      this.loading = this.fetch().catch((error: unknown) => {
        this.loading = null;
        throw error;
      });
    }
    return this.loading;
  }

  providerList(): readonly BackendProviderInfo[] {
    return [...this.providers.values()];
  }

  provider(id: string): BackendProviderInfo | undefined {
    return this.providers.get(id);
  }

  modelsOf(providerId: string): readonly BackendModel[] {
    return [...this.catalog.values()].filter((model) => model.provider === providerId);
  }

  setProviders(list: readonly BackendProviderInfo[]): void {
    this.providers = new Map(list.map((entry) => [entry.id, entry]));
  }

  setCatalog(models: readonly BackendModel[]): void {
    this.catalog = new Map(models.map((model) => [ModelDirectory.key(model.provider, model.id), model]));
  }

  static key(provider: string, model: string): string {
    return `${provider}::${model}`;
  }

  static split(modelId: string): { readonly provider: string; readonly model: string } | null {
    const index = modelId.indexOf("::");
    if (index <= 0) return null;
    return { provider: modelId.slice(0, index), model: modelId.slice(index + 2) };
  }

  static shortName(providerId: string): string {
    return providerId.startsWith(PROVIDER_PREFIX) ? providerId.slice(PROVIDER_PREFIX.length) : providerId;
  }

  static displayName(providerId: string): string {
    const short = ModelDirectory.shortName(providerId);
    return NAMES[short] ?? short.split(".").pop() ?? short;
  }

  static harnessOf(providerId: string): (typeof HARNESSES)[string] | null {
    return HARNESSES[ModelDirectory.shortName(providerId)] ?? null;
  }

  brandFor(providerId: string, model: string): ProviderId {
    const short = ModelDirectory.shortName(providerId);
    const harness = HARNESSES[short];
    if (harness) return harness.provider;
    const direct = DIRECT[short];
    if (direct) return direct;
    const lower = model.toLowerCase();
    for (const [prefix, brand] of MAKERS) if (lower.startsWith(prefix)) return brand;
    if (short === "openrouter") return "openrouter";
    return "generic";
  }

  harness(providerId: string): Harness | null {
    const harness = ModelDirectory.harnessOf(providerId);
    if (!harness) return null;
    const limitations = this.providers.get(providerId)?.limitations ?? [];
    return { id: harness.id, name: harness.name, degraded: limitations.map((notice) => ModelDirectory.notice(notice)) };
  }

  option(providerId: string, model: string): ModelOption {
    const entry = this.catalog.get(ModelDirectory.key(providerId, model));
    return {
      model: { id: ModelDirectory.key(providerId, model), name: entry?.name ?? model, provider: this.brandFor(providerId, model) },
      harness: this.harness(providerId),
    };
  }

  options(): readonly ModelOption[] {
    const result: ModelOption[] = [];
    for (const provider of this.providers.values()) {
      for (const model of provider.models) result.push(this.option(provider.id, model));
    }
    return result;
  }

  catalogModels(): readonly CatalogModel[] {
    const result: CatalogModel[] = [];
    const seen = new Set<string>();
    for (const model of this.catalog.values()) {
      seen.add(ModelDirectory.key(model.provider, model.id));
      result.push(this.toCatalog(model));
    }
    for (const provider of this.providers.values()) {
      for (const id of provider.models) {
        if (seen.has(ModelDirectory.key(provider.id, id))) continue;
        result.push(
          this.toCatalog({
            provider: provider.id,
            id,
            name: id,
            contextSize: null,
            capabilities: [],
            inputPrice: null,
            outputPrice: null,
            cachedPrice: null,
          }),
        );
      }
    }
    return result;
  }

  static notice(notice: Notice): LocalizedText {
    return { key: `backend.${notice.key}`, params: notice.params, fallback: notice.key };
  }

  private toCatalog(model: BackendModel): CatalogModel {
    const capabilities = new Set<ModelCapability>();
    for (const raw of model.capabilities) {
      const lower = raw.toLowerCase();
      for (const [needle, capability] of CAPABILITIES) if (lower.includes(needle)) capabilities.add(capability);
    }
    return {
      id: ModelDirectory.key(model.provider, model.id),
      name: model.name,
      entryId: model.provider,
      provider: this.brandFor(model.provider, model.id),
      harness: ModelDirectory.harnessOf(model.provider)?.id ?? null,
      contextTokens: model.contextSize,
      capabilities: [...capabilities],
      inputPerMillion: model.inputPrice,
      outputPerMillion: model.outputPrice,
      recommended: model.capabilities.includes("recommended"),
    };
  }

  async refreshProviders(): Promise<void> {
    this.receiveProviders(await this.connection.call("providers.list", {}));
  }

  private receiveProviders(providers: Result<"providers.list">): void {
    for (const entry of providers) noteNewer(this.connection.revisions, `provider:${entry.id}`, entry.revision);
    this.setProviders(
      providers.map((entry) => ({
        id: entry.id,
        kind: entry.kind,
        detected: entry.detected,
        hasKey: entry.hasKey,
        baseURL: entry.baseURL ?? null,
        models: entry.models,
        limitations: entry.limitations,
        enforceableModes: entry.enforceableModes,
        attachmentTypes: entry.attachmentTypes ?? null,
        canLogin: entry.capabilities.login,
      })),
    );
  }

  private async fetch(): Promise<void> {
    const [providers, catalog] = await Promise.all([
      this.connection.call("providers.list", {}),
      this.connection.call("models.search", { limit: 500 }),
    ]);
    this.receiveProviders(providers);
    const models = [...catalog.models];
    for (let offset = models.length; offset < Math.min(catalog.total, 5000); offset += 500) {
      const page = await this.connection.call("models.search", { limit: 500, offset });
      if (page.models.length === 0) break;
      models.push(...page.models);
    }
    this.setCatalog(models);
  }
}

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
