export type LocaleCode = "en" | "es" | "ru" | "pt-BR";

export interface LocaleInfo {
  readonly code: LocaleCode;
  readonly nativeName: string;
}

export const SUPPORTED_LOCALES: readonly LocaleInfo[] = [
  { code: "en", nativeName: "English" },
  { code: "es", nativeName: "Español" },
  { code: "ru", nativeName: "Русский" },
  { code: "pt-BR", nativeName: "Português (Brasil)" },
];

export const FALLBACK_LOCALE: LocaleCode = "en";
