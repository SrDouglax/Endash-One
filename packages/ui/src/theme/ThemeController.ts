import { BrowserMediaQuery, type MediaQuerySource } from "../support/MediaQuery";
import { Observable } from "../support/Observable";
import { defaultThemes, type ThemePair, type ThemeTokens } from "./tokens";
import { TokenSerializer } from "./TokenSerializer";

export type ThemePreference = "system" | "light" | "dark";

export interface ThemeSnapshot {
  readonly preference: ThemePreference;
  readonly tokens: ThemeTokens;
}

export class ThemeController extends Observable {
  private preferenceValue: ThemePreference;
  private snapshotValue: ThemeSnapshot;
  private stopWatching: (() => void) | null = null;
  private target: HTMLElement | null = null;

  constructor(
    private themes: ThemePair = defaultThemes,
    private readonly systemDark: MediaQuerySource = new BrowserMediaQuery("(prefers-color-scheme: dark)"),
    private readonly serializer: TokenSerializer = new TokenSerializer(),
    preference: ThemePreference = "system",
  ) {
    super();
    this.preferenceValue = preference;
    this.snapshotValue = this.resolve();
  }

  readonly getSnapshot = (): ThemeSnapshot => this.snapshotValue;

  get preference(): ThemePreference {
    return this.preferenceValue;
  }

  get tokens(): ThemeTokens {
    return this.snapshotValue.tokens;
  }

  attach(target: HTMLElement): () => void {
    this.target = target;
    this.stopWatching = this.systemDark.watch(() => this.refresh());
    this.write();
    return () => this.detach();
  }

  setPreference(preference: ThemePreference): void {
    if (preference === this.preferenceValue) return;
    this.preferenceValue = preference;
    this.refresh();
  }

  setThemes(themes: ThemePair): void {
    this.themes = themes;
    this.refresh();
  }

  private detach(): void {
    this.stopWatching?.();
    this.stopWatching = null;
    this.target = null;
  }

  private refresh(): void {
    this.snapshotValue = this.resolve();
    this.write();
    this.notify();
  }

  private resolve(): ThemeSnapshot {
    const dark =
      this.preferenceValue === "dark" || (this.preferenceValue === "system" && this.systemDark.matches());
    return { preference: this.preferenceValue, tokens: dark ? this.themes.dark : this.themes.light };
  }

  private write(): void {
    if (!this.target) return;
    const tokens = this.snapshotValue.tokens;
    for (const [name, value] of this.serializer.toVariables(tokens)) {
      this.target.style.setProperty(name, value);
    }
    this.target.dataset.theme = tokens.scheme;
    this.target.style.colorScheme = tokens.scheme;
  }
}
