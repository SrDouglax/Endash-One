import type { Unsubscribe } from "./AgentWorkspaceSource";
import type { HarnessId, LocalizedText, PermissionMode, ProviderId } from "./types";

export type ProviderEntryKind = "subscription" | "acp" | "apiKey";

export type ProviderHealth =
  | "ready"
  | "needsLogin"
  | "needsUpdate"
  | "notInstalled"
  | "needsKey"
  | "unreachable"
  | "checking";

export function isUsable(health: ProviderHealth): boolean {
  return health === "ready" || health === "needsUpdate";
}

export type ProviderOperation = "detecting" | "installing" | "updating" | "loggingIn" | "verifyingKey";

export type ProviderBrand =
  | { readonly kind: "provider"; readonly id: ProviderId }
  | { readonly kind: "harness"; readonly id: HarnessId }
  | { readonly kind: "company"; readonly id: "anthropic" | "google" }
  | { readonly kind: "generic" };

export function providerName(entry: Pick<ProviderEntry, "name" | "label">, text: (message: LocalizedText) => string): string {
  return entry.label ? text(entry.label) : entry.name;
}

export interface ProviderCapabilities {
  readonly setup: boolean;
  readonly login: boolean;
  readonly key: boolean;
  readonly baseUrl: boolean;
  readonly executable: boolean;
}

export interface ProviderEntry {
  readonly id: string;
  readonly name: string;
  readonly label?: LocalizedText;
  readonly kind: ProviderEntryKind;
  readonly brand: ProviderBrand;
  readonly health: ProviderHealth;
  readonly version: string | null;
  readonly latestVersion: string | null;
  readonly account: LocalizedText | null;
  readonly keyHint: string | null;
  readonly baseUrl: string | null;
  readonly modelCount: number;
  readonly checkedAt: number | null;
  readonly operation: ProviderOperation | null;
  readonly message: LocalizedText | null;
  readonly capabilities: ProviderCapabilities;
  readonly executable: string | null;
  readonly enforceableModes?: readonly PermissionMode[];
}

export type ModelCapability = "tools" | "vision" | "reasoning" | "audio";

export interface CatalogModel {
  readonly id: string;
  readonly name: string;
  readonly entryId: string;
  readonly provider: ProviderId;
  readonly harness: HarnessId | null;
  readonly contextTokens: number | null;
  readonly capabilities: readonly ModelCapability[];
  readonly inputPerMillion: number | null;
  readonly outputPerMillion: number | null;
  readonly recommended?: boolean;
}

export interface ProviderSnapshot {
  readonly providers: readonly ProviderEntry[];
  readonly models: readonly CatalogModel[];
  readonly catalogRefreshedAt: number | null;
  readonly catalogRefreshing: boolean;
}

export type ProviderEvent =
  | { readonly type: "providerUpdated"; readonly provider: ProviderEntry }
  | { readonly type: "providersReplaced"; readonly providers: readonly ProviderEntry[] }
  | { readonly type: "catalogRefreshing" }
  | { readonly type: "catalogUpdated"; readonly models: readonly CatalogModel[]; readonly refreshedAt: number | null }
  | { readonly type: "catalogSettled" }
  | { readonly type: "catalogFailed"; readonly message: LocalizedText };

export type ProviderEventListener = (event: ProviderEvent) => void;

export interface ProviderCommands {
  detect(entryId?: string): Promise<void>;
  install(entryId: string): Promise<void>;
  update(entryId: string): Promise<void>;
  logIn(entryId: string): Promise<void>;
  setApiKey(entryId: string, apiKey: string, baseUrl?: string): Promise<void>;
  removeApiKey(entryId: string): Promise<void>;
  configureExecutable(entryId: string, executable: string, args: readonly string[]): Promise<void>;
  refreshCatalog(): Promise<void>;
}

export interface ProviderSource extends ProviderCommands {
  loadProviders(): Promise<ProviderSnapshot>;
  subscribe(listener: ProviderEventListener): Unsubscribe;
  dispose(): void;
}
