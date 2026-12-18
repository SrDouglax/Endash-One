export type LocaleCode = "en" | "es" | "ru" | "pt-BR";

export interface LocaleInfo {
  readonly code: LocaleCode;
  readonly nativeName: string;
  readonly englishName: string;
}

export const SUPPORTED_LOCALES: readonly LocaleInfo[] = [
  { code: "en", nativeName: "English", englishName: "English" },
  { code: "es", nativeName: "Español", englishName: "Spanish" },
  { code: "ru", nativeName: "Русский", englishName: "Russian" },
  { code: "pt-BR", nativeName: "Português (Brasil)", englishName: "Portuguese (Brazil)" },
];

export const FALLBACK_LOCALE: LocaleCode = "en";
