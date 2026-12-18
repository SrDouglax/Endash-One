import { Observable } from "../support/Observable";
import { FALLBACK_LOCALE, SUPPORTED_LOCALES, type LocaleCode } from "./locales";

export type LocalePreference = "system" | LocaleCode;

export interface LocaleSnapshot {
  readonly preference: LocalePreference;
  readonly locale: LocaleCode;
}

export interface SystemLanguages {
  current(): readonly string[];
  watch(onChange: () => void): () => void;
}

export class BrowserLanguages implements SystemLanguages {
  current(): readonly string[] {
    if (typeof navigator === "undefined") return [];
    return navigator.languages?.length ? navigator.languages : [navigator.language];
  }

  watch(onChange: () => void): () => void {
    if (typeof window === "undefined") return () => undefined;
    window.addEventListener("languagechange", onChange);
    return () => window.removeEventListener("languagechange", onChange);
  }
}

export class LocaleController extends Observable {
  private snapshotValue: LocaleSnapshot;

  constructor(
    private preferenceValue: LocalePreference = "system",
    private readonly system: SystemLanguages = new BrowserLanguages(),
    private readonly supported: readonly LocaleCode[] = SUPPORTED_LOCALES.map((locale) => locale.code),
  ) {
    super();
    this.snapshotValue = this.resolve();
  }

  readonly getSnapshot = (): LocaleSnapshot => this.snapshotValue;

  get locale(): LocaleCode {
    return this.snapshotValue.locale;
  }

  attach(target: HTMLElement): () => void {
    const stopWatching = this.system.watch(() => this.refresh());
    const write = () => {
      target.lang = this.snapshotValue.locale;
    };
    write();
    const unsubscribe = this.subscribe(write);
    return () => {
      unsubscribe();
      stopWatching();
    };
  }

  setPreference(preference: LocalePreference): void {
    if (preference === this.preferenceValue) return;
    this.preferenceValue = preference;
    this.refresh();
  }

  private refresh(): void {
    const next = this.resolve();
    if (next.locale === this.snapshotValue.locale && next.preference === this.snapshotValue.preference) return;
    this.snapshotValue = next;
    this.notify();
  }

  private resolve(): LocaleSnapshot {
    if (this.preferenceValue !== "system") return { preference: this.preferenceValue, locale: this.preferenceValue };
    return { preference: "system", locale: this.match(this.system.current()) };
  }

  private match(languages: readonly string[]): LocaleCode {
    for (const language of languages) {
      const normalized = language.toLowerCase();
      const exact = this.supported.find((code) => code.toLowerCase() === normalized);
      if (exact) return exact;
      const base = normalized.split("-")[0];
      const partial = this.supported.find((code) => code.toLowerCase().split("-")[0] === base);
      if (partial) return partial;
    }
    return FALLBACK_LOCALE;
  }
}

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
