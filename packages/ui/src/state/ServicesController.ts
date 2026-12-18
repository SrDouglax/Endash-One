import { WorkspaceCommandError, type Unsubscribe } from "../data/AgentWorkspaceSource";
import type { ServicesSource, ServicesTopic } from "../data/ServicesSource";
import type { I18n } from "../i18n/I18n";
import { BackendThemeMapper } from "../theme/BackendThemeMapper";
import type { ThemeController } from "../theme/ThemeController";
import type { ViewStore } from "./ViewStore";

export type ScreenCapture = () => Promise<string>;

export type LoadResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string };

export class ServicesController {
  private unsubscribe: Unsubscribe | null = null;
  private readonly mapper = new BackendThemeMapper();

  constructor(
    readonly source: ServicesSource | null,
    private readonly view: ViewStore,
    private readonly i18n: I18n,
    private readonly theme: ThemeController,
    private readonly screen: ScreenCapture | null,
  ) {}

  get available(): boolean {
    return this.source !== null;
  }

  get canCapture(): boolean {
    return this.screen !== null;
  }

  start(): void {
    if (!this.source || this.unsubscribe) return;
    this.unsubscribe = this.source.subscribe((topic) => {
      if (topic === "themes") void this.applyTheme();
    });
    void this.applyTheme();
  }

  stop(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  dispose(): void {
    this.stop();
    this.source?.dispose();
  }

  watch(topics: readonly ServicesTopic[], listener: () => void): Unsubscribe {
    if (!this.source) return () => {};
    return this.source.subscribe((topic) => {
      if (topics.includes(topic)) listener();
    });
  }

  async run<T>(task: (source: ServicesSource) => Promise<T>, success?: string): Promise<T | null> {
    if (!this.source) return null;
    try {
      const result = await task(this.source);
      if (success) this.view.toast(success);
      return result;
    } catch (error) {
      this.fail(error);
      return null;
    }
  }

  async load<T>(task: (source: ServicesSource) => Promise<T>): Promise<LoadResult<T> | null> {
    if (!this.source) return null;
    try {
      return { ok: true, value: await task(this.source) };
    } catch (error) {
      return { ok: false, error: this.describe(error) };
    }
  }

  async quiet<T>(task: (source: ServicesSource) => Promise<T>): Promise<T | null> {
    if (!this.source) return null;
    try {
      return await task(this.source);
    } catch {
      return null;
    }
  }

  async attempt(task: (source: ServicesSource) => Promise<unknown>, success?: string): Promise<boolean> {
    if (!this.source) return false;
    try {
      await task(this.source);
      if (success) this.view.toast(success);
      return true;
    } catch (error) {
      this.fail(error);
      return false;
    }
  }

  async capture(): Promise<string | null> {
    if (!this.screen) return null;
    try {
      return await this.screen();
    } catch (error) {
      this.fail(error);
      return null;
    }
  }

  describe(error: unknown): string {
    if (error instanceof WorkspaceCommandError) return this.i18n.text(error);
    if (error instanceof Error) return error.message;
    return String(error);
  }

  private async applyTheme(): Promise<void> {
    if (!this.source) return;
    try {
      const list = await this.source.listThemes();
      const selected = list.selected ? list.themes.find((theme) => theme.id === list.selected) : undefined;
      this.theme.setOverride(selected ? this.mapper.toOverride(selected, this.theme.tokens) : null);
    } catch {
      return;
    }
  }

  private fail(error: unknown): void {
    this.view.toast(this.i18n.t("toast.failed", { reason: this.describe(error) }), "danger", 5200);
  }
}

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
