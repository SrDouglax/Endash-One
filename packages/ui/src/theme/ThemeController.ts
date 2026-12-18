import { BrowserMediaQuery, type MediaQuerySource } from "../support/MediaQuery";
import { Observable } from "../support/Observable";
import { BackendThemeMapper, type ThemeOverride } from "./BackendThemeMapper";
import { defaultThemes, type ThemePair, type ThemeTokens } from "./tokens";
import { TokenSerializer } from "./TokenSerializer";

export type ThemePreference = "system" | "light" | "dark";

export interface ThemeSnapshot {
  readonly preference: ThemePreference;
  readonly tokens: ThemeTokens;
  readonly override: ThemeOverride | null;
}

export class ThemeController extends Observable {
  private preferenceValue: ThemePreference;
  private snapshotValue: ThemeSnapshot;
  private stopWatching: (() => void) | null = null;
  private target: HTMLElement | null = null;
  private overrideValue: ThemeOverride | null = null;
  private readonly mapper = new BackendThemeMapper();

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

  setOverride(override: ThemeOverride | null): void {
    this.overrideValue = override;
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
    const override = this.overrideValue;
    if (override) {
      const base = override.mode === "dark" ? this.themes.dark : this.themes.light;
      return { preference: this.preferenceValue, tokens: this.mapper.apply(base, override), override };
    }
    const dark =
      this.preferenceValue === "dark" || (this.preferenceValue === "system" && this.systemDark.matches());
    return { preference: this.preferenceValue, tokens: dark ? this.themes.dark : this.themes.light, override: null };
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

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
