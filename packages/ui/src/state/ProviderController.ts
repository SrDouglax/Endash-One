import { WorkspaceCommandError, type Unsubscribe } from "../data/AgentWorkspaceSource";
import type { ProviderSource } from "../data/ProviderSource";
import type { I18n } from "../i18n/I18n";
import type { ProviderStore } from "./ProviderStore";
import type { ViewStore } from "./ViewStore";

export class ProviderController {
  private unsubscribe: Unsubscribe | null = null;

  constructor(
    private readonly source: ProviderSource | null,
    readonly store: ProviderStore,
    private readonly view: ViewStore,
    private readonly i18n: I18n,
  ) {}

  async start(): Promise<void> {
    if (!this.source || this.unsubscribe) return;
    const source = this.source;
    this.store.setStatus("loading");
    this.unsubscribe = source.subscribe((event) => {
      this.store.apply(event);
      if (event.type === "catalogFailed") this.view.toast(this.i18n.text(event.message), "danger");
    });
    try {
      this.store.hydrate(await source.loadProviders());
    } catch (error) {
      this.store.setStatus("failed");
      this.fail(error);
    }
  }

  stop(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  dispose(): void {
    this.stop();
    this.source?.dispose();
  }

  detect(entryId?: string): Promise<boolean> {
    return this.run((source) => source.detect(entryId));
  }

  async install(entryId: string): Promise<void> {
    const name = this.name(entryId);
    if (await this.run((source) => source.install(entryId))) this.view.toast(this.i18n.t("providers.toast.installed", { name }));
  }

  async update(entryId: string): Promise<void> {
    const name = this.name(entryId);
    if (await this.run((source) => source.update(entryId))) this.view.toast(this.i18n.t("providers.toast.updated", { name }));
  }

  async logIn(entryId: string): Promise<void> {
    const name = this.name(entryId);
    if (await this.run((source) => source.logIn(entryId))) this.view.toast(this.i18n.t("providers.toast.loggedIn", { name }));
  }

  async setApiKey(entryId: string, apiKey: string, baseUrl?: string): Promise<boolean> {
    const name = this.name(entryId);
    const ok = await this.run((source) => source.setApiKey(entryId, apiKey, baseUrl));
    if (ok) this.view.toast(this.i18n.t("providers.toast.keySaved", { name }));
    return ok;
  }

  async removeApiKey(entryId: string): Promise<void> {
    const name = this.name(entryId);
    if (await this.run((source) => source.removeApiKey(entryId))) this.view.toast(this.i18n.t("providers.toast.keyRemoved", { name }));
  }

  async refreshCatalog(): Promise<void> {
    if (await this.run((source) => source.refreshCatalog())) this.view.toast(this.i18n.t("providers.toast.catalogRefreshed"));
  }

  private async run(command: (source: ProviderSource) => Promise<void>): Promise<boolean> {
    if (!this.source) return false;
    try {
      await command(this.source);
      return true;
    } catch (error) {
      this.fail(error);
      return false;
    }
  }

  private fail(error: unknown): void {
    const reason =
      error instanceof WorkspaceCommandError ? this.i18n.text(error) : error instanceof Error ? error.message : String(error);
    this.view.toast(this.i18n.t("toast.failed", { reason }), "danger", 5200);
  }

  private name(entryId: string): string {
    return this.store.state.providers.find((entry) => entry.id === entryId)?.name ?? entryId;
  }
}
