import type { ProviderHealth as BackendHealth, SetupEvent } from "@endash/protocol";
import { WorkspaceCommandError, type Unsubscribe } from "../AgentWorkspaceSource";
import type {
  ProviderBrand,
  ProviderEntry,
  ProviderEntryKind,
  ProviderEventListener,
  ProviderHealth,
  ProviderOperation,
  ProviderSnapshot,
  ProviderSource,
} from "../ProviderSource";
import type { HarnessId } from "../types";
import type { BackendConnection, BackendEventEnvelope } from "./BackendConnection";
import { ModelDirectory, type BackendProviderInfo } from "./ModelDirectory";
import { FROM_BACKEND_MODE } from "./ProtocolWorkspaceSource";
import { isSettingsConflict, noteNewer } from "./revisions";

type SetupAction = SetupEvent["action"];

interface Operation {
  readonly entryId: string;
  readonly action: SetupAction;
  resolve(): void;
  reject(error: Error): void;
}

const OPERATIONS: Readonly<Record<SetupAction, ProviderOperation>> = {
  install: "installing",
  update: "updating",
  login: "loggingIn",
};

const SUBSCRIPTIONS = new Set(["claude", "codex"]);
const INSTALLABLE = new Set(["claude", "codex", "opencode", "antigravity"]);

const GENERIC_NAMES: Readonly<Record<string, string>> = {
  acp: "providers.name.acp",
  compatible: "providers.name.compatible",
};

export class ProtocolProviderSource implements ProviderSource {
  private static host(url: string | undefined | null): string | null {
    if (!url) return null;
    try {
      return new URL(url).host || null;
    } catch {
      return null;
    }
  }

  private readonly listeners = new Set<ProviderEventListener>();
  private readonly health = new Map<string, BackendHealth>();
  private readonly busy = new Map<string, ProviderOperation>();
  private readonly operations = new Map<string, Operation>();
  private readonly settled = new Map<string, SetupEvent>();
  private readonly detach: Unsubscribe;
  private refreshedAt: number | null = null;
  private refreshFailures: Set<string> | null = null;
  private readonly executables = new Map<string, string>();
  private reloadTimer: ReturnType<typeof setTimeout> | null = null;
  private catalogTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly connection: BackendConnection,
    private readonly directory: ModelDirectory,
  ) {
    this.detach = connection.listen((envelope) => this.receive(envelope));
  }

  async loadProviders(): Promise<ProviderSnapshot> {
    await this.connection.open();
    await this.directory.load();
    const health = await this.connection.call("providers.health", {});
    for (const entry of health) this.health.set(entry.id, entry);
    return {
      providers: this.entries(),
      models: this.directory.catalogModels(),
      catalogRefreshedAt: this.refreshedAt,
      catalogRefreshing: false,
    };
  }

  subscribe(listener: ProviderEventListener): Unsubscribe {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  dispose(): void {
    this.detach();
    this.listeners.clear();
    if (this.reloadTimer) clearTimeout(this.reloadTimer);
    if (this.catalogTimer) clearTimeout(this.catalogTimer);
  }

  async detect(entryId?: string): Promise<void> {
    const ids = entryId ? [entryId] : this.directory.providerList().map((entry) => entry.id);
    for (const id of ids) this.mark(id, "detecting");
    try {
      const health = await this.connection.call("providers.detect", entryId ? { id: entryId } : {});
      for (const entry of health) this.health.set(entry.id, entry);
    } finally {
      for (const id of ids) this.mark(id, null);
    }
  }

  install(entryId: string): Promise<void> {
    return this.setup(entryId, "install");
  }

  update(entryId: string): Promise<void> {
    return this.setup(entryId, "update");
  }

  logIn(entryId: string): Promise<void> {
    return this.setup(entryId, "login");
  }

  async setApiKey(entryId: string, apiKey: string, baseUrl?: string): Promise<void> {
    this.mark(entryId, "verifyingKey");
    try {
      if (baseUrl) await this.configure(entryId, { baseURL: baseUrl });
      await this.connection.call("providers.setKey", { id: entryId, key: apiKey });
      await this.reloadProviders();
    } finally {
      this.mark(entryId, null);
    }
  }

  async removeApiKey(entryId: string): Promise<void> {
    await this.connection.call("providers.deleteKey", { id: entryId });
    await this.reloadProviders();
  }

  async configureExecutable(entryId: string, executable: string, args: readonly string[]): Promise<void> {
    await this.configure(entryId, { executable, args: [...args] });
    this.executables.set(entryId, executable);
    await this.reloadProviders();
  }

  async refreshCatalog(): Promise<void> {
    const failures = new Set<string>();
    this.refreshFailures = failures;
    this.send({ type: "catalogRefreshing" });
    try {
      const health = await this.connection.call("models.refresh", {});
      for (const entry of health) this.health.set(entry.id, entry);
      await this.reloadCatalog();
    } catch (error) {
      this.send({ type: "catalogSettled" });
      throw error;
    } finally {
      if (this.refreshFailures === failures) this.refreshFailures = null;
    }
    if (failures.size > 0) {
      throw new WorkspaceCommandError({
        key: "providers.catalogPartial",
        params: { names: [...failures].map((id) => ModelDirectory.displayName(id)).join(", ") },
      });
    }
  }

  private async configure(entryId: string, change: { readonly baseURL?: string; readonly executable?: string; readonly args?: string[] }): Promise<void> {
    const key = `provider:${entryId}`;
    try {
      await this.connection.call("providers.configure", { id: entryId, ...change, revision: this.connection.revisions.get(key) });
    } catch (error) {
      if (isSettingsConflict(error)) {
        this.connection.revisions.forget(key);
        await this.reloadProviders().catch(() => undefined);
      }
      throw error;
    }
    await this.directory.refreshProviders().catch(() => undefined);
  }

  private async setup(entryId: string, action: SetupAction): Promise<void> {
    this.mark(entryId, OPERATIONS[action]);
    try {
      const method = action === "install" ? "providers.install" : action === "update" ? "providers.update" : "providers.login";
      const { operation } = await this.connection.call(method, { id: entryId });
      await new Promise<void>((resolve, reject) => {
        this.operations.set(operation, { entryId, action, resolve, reject });
        const early = this.settled.get(operation);
        if (early) this.settle(early);
      });
      await this.reloadProviders();
    } finally {
      this.mark(entryId, null);
    }
  }

  private settle(event: SetupEvent): void {
    const operation = this.operations.get(event.operation);
    if (!operation) {
      this.settled.set(event.operation, event);
      return;
    }
    this.operations.delete(event.operation);
    this.settled.delete(event.operation);
    if (event.phase === "completed") {
      operation.resolve();
      return;
    }
    operation.reject(
      new WorkspaceCommandError({ key: `backend.${event.notice.key}`, params: event.notice.params, fallback: event.notice.key }),
    );
  }

  private receive({ event, live }: BackendEventEnvelope): void {
    if (event.type === "provider.configured") noteNewer(this.connection.revisions, `provider:${event.payload.id}`, event.payload.revision);
    if (!live) return;
    switch (event.type) {
      case "provider.health":
        this.health.set(event.payload.id, event.payload);
        this.publish(event.payload.id);
        return;
      case "provider.setup":
        if (["completed", "denied", "failed", "cancelled"].includes(event.payload.phase)) this.settle(event.payload);
        return;
      case "provider.keyChanged":
      case "provider.configured":
      case "plugin.lifecycle":
      case "feature.changed":
        this.scheduleReload();
        return;
      case "models.refreshed":
        this.refreshedAt = Date.parse(event.payload.refreshedAt) || Date.now();
        this.scheduleCatalog();
        return;
      case "models.refreshFailed":
        if (this.refreshFailures) {
          this.refreshFailures.add(event.payload.id);
          return;
        }
        this.send({ type: "catalogFailed", message: { key: "providers.catalogFailed", params: { name: ModelDirectory.displayName(event.payload.id) } } });
        return;
      default:
        return;
    }
  }

  private scheduleReload(): void {
    if (this.reloadTimer) clearTimeout(this.reloadTimer);
    this.reloadTimer = setTimeout(() => {
      this.reloadTimer = null;
      void this.reloadProviders().catch(() => {});
    }, 120);
  }

  private scheduleCatalog(): void {
    if (this.catalogTimer) clearTimeout(this.catalogTimer);
    this.catalogTimer = setTimeout(() => {
      this.catalogTimer = null;
      void this.reloadCatalog().catch(() => {});
    }, 400);
  }

  private async reloadProviders(): Promise<void> {
    await this.directory.load(true);
    const health = await this.connection.call("providers.health", {});
    for (const entry of health) this.health.set(entry.id, entry);
    this.send({ type: "providersReplaced", providers: this.entries() });
    this.send({ type: "catalogUpdated", models: this.directory.catalogModels(), refreshedAt: this.refreshedAt });
  }

  private async reloadCatalog(): Promise<void> {
    await this.directory.load(true);
    this.send({ type: "catalogUpdated", models: this.directory.catalogModels(), refreshedAt: this.refreshedAt });
    this.send({ type: "providersReplaced", providers: this.entries() });
  }

  private mark(entryId: string, operation: ProviderOperation | null): void {
    if (operation) this.busy.set(entryId, operation);
    else this.busy.delete(entryId);
    this.publish(entryId);
  }

  private publish(entryId: string): void {
    const info = this.directory.provider(entryId);
    if (info) this.send({ type: "providerUpdated", provider: this.entry(info) });
  }

  private send(event: Parameters<ProviderEventListener>[0]): void {
    for (const listener of this.listeners) listener(event);
  }

  private entries(): ProviderEntry[] {
    return this.directory.providerList().map((info) => this.entry(info));
  }

  private entry(info: BackendProviderInfo): ProviderEntry {
    const short = ModelDirectory.shortName(info.id);
    const harness = ModelDirectory.harnessOf(info.id);
    const local = info.kind !== "plugin";
    const kind: ProviderEntryKind = info.kind === "harness" || harness ? (SUBSCRIPTIONS.has(short) ? "subscription" : "acp") : "apiKey";
    const health = this.health.get(info.id);
    let status: ProviderHealth =
      health?.status ?? (!local ? (info.detected ? "ready" : "unreachable") : kind === "apiKey" ? (info.hasKey ? "unreachable" : "needsKey") : "notInstalled");
    if (kind === "apiKey" && local && status === "needsLogin") status = "needsKey";
    if (!local && status === "needsKey") status = "ready";
    const operation = this.busy.get(info.id) ?? null;
    return {
      id: info.id,
      name: ModelDirectory.displayName(info.id),
      ...(GENERIC_NAMES[short] ? { label: { key: GENERIC_NAMES[short], fallback: ModelDirectory.displayName(info.id) } } : {}),
      kind,
      brand: this.brand(short, harness?.id ?? null),
      health: operation === "detecting" ? "checking" : status,
      version: health?.version ?? null,
      latestVersion: health?.latest ?? null,
      account: kind !== "apiKey" && health?.loggedIn ? { key: "core.account.signedIn" } : null,
      keyHint: kind === "apiKey" && info.hasKey ? "••••" : null,
      baseUrl: info.baseURL,
      modelCount: this.directory.modelsOf(info.id).length || info.models.length,
      checkedAt: health ? Date.parse(health.checkedAt) || null : null,
      operation,
      message: status === "unreachable" ? { key: "core.providerMessage.unreachable", params: { host: ProtocolProviderSource.host(info.baseURL) ?? ModelDirectory.displayName(info.id) } } : null,
      capabilities: {
        setup: local && info.kind === "harness" && INSTALLABLE.has(short),
        login: local && info.kind === "harness" && info.canLogin,
        key: info.kind === "api" && short !== "acp" && !harness,
        baseUrl: info.kind === "api" && short === "compatible",
        executable: local && short === "acp",
      },
      executable: this.executables.get(info.id) ?? null,
      enforceableModes: info.enforceableModes.map((mode) => FROM_BACKEND_MODE[mode]),
    };
  }

  private brand(short: string, harness: HarnessId | null): ProviderBrand {
    if (harness) return { kind: "harness", id: harness };
    if (short === "anthropic" || short === "google") return { kind: "company", id: short };
    if (short === "openai" || short === "openrouter") return { kind: "provider", id: short };
    return { kind: "generic" };
  }
}

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
