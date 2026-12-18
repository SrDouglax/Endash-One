import type { LocalizedText, MessageParam } from "../data/types";
import { Observable } from "../support/Observable";
import type { LocaleController } from "./LocaleController";
import { FALLBACK_LOCALE, type LocaleCode } from "./locales";
import { isPluralMessage, type MessageTree, type MessageValue } from "./MessageCatalog";

export type MessageParams = Readonly<Record<string, MessageParam>>;

const PLACEHOLDER = /\{(\w+)\}/g;

export class Translator<Key extends string = string> extends Observable {
  private readonly catalogs = new Map<string, Map<string, MessageValue>>();
  private readonly pluralRules = new Map<string, Intl.PluralRules>();
  private readonly numberFormats = new Map<string, Intl.NumberFormat>();
  private revision = 0;

  constructor(
    private readonly locales: LocaleController,
    bundles: Readonly<Partial<Record<LocaleCode, MessageTree>>>,
  ) {
    super();
    for (const [locale, tree] of Object.entries(bundles)) {
      if (tree) this.register(locale, tree);
    }
    locales.subscribe(() => this.bump());
  }

  readonly getRevision = (): number => this.revision;

  get locale(): LocaleCode {
    return this.locales.locale;
  }

  register(locale: string, tree: MessageTree, namespace?: string): void {
    const target = this.catalogs.get(locale) ?? new Map<string, MessageValue>();
    this.flatten(tree, namespace ? `${namespace}.` : "", target);
    this.catalogs.set(locale, target);
    this.bump();
  }

  t(key: Key, params?: MessageParams): string {
    return this.lookup(key, params) ?? key;
  }

  text(message: LocalizedText): string {
    return this.lookup(message.key, message.params) ?? message.fallback ?? message.key;
  }

  has(key: string): boolean {
    return this.chain().some((locale) => this.catalogs.get(locale)?.has(key));
  }

  private lookup(key: string, params?: MessageParams): string | null {
    for (const locale of this.chain()) {
      const value = this.catalogs.get(locale)?.get(key);
      if (value !== undefined) return this.render(value, locale, params);
    }
    return null;
  }

  private chain(): string[] {
    const locale = this.locales.locale;
    const base = locale.split("-")[0] ?? locale;
    return [...new Set([locale, base, FALLBACK_LOCALE])];
  }

  private render(value: MessageValue, locale: string, params?: MessageParams): string {
    let template: string;
    if (isPluralMessage(value)) {
      const count = Number(params?.count ?? 0);
      const category = this.rules(locale).select(count);
      template = (count === 0 ? value.zero : undefined) ?? value[category] ?? value.other;
    } else {
      template = value;
    }
    if (!params) return template;
    return template.replace(PLACEHOLDER, (match, name: string) => {
      const param = params[name];
      if (param === undefined) return match;
      if (typeof param === "number") return this.numbers(locale).format(param);
      return typeof param === "string" ? param : this.text(param);
    });
  }

  private rules(locale: string): Intl.PluralRules {
    let rules = this.pluralRules.get(locale);
    if (!rules) {
      rules = new Intl.PluralRules(locale);
      this.pluralRules.set(locale, rules);
    }
    return rules;
  }

  private numbers(locale: string): Intl.NumberFormat {
    let format = this.numberFormats.get(locale);
    if (!format) {
      format = new Intl.NumberFormat(locale);
      this.numberFormats.set(locale, format);
    }
    return format;
  }

  private flatten(tree: MessageTree, prefix: string, target: Map<string, MessageValue>): void {
    for (const [key, value] of Object.entries(tree)) {
      if (typeof value === "string" || isPluralMessage(value)) target.set(`${prefix}${key}`, value);
      else this.flatten(value, `${prefix}${key}.`, target);
    }
  }

  private bump(): void {
    this.revision += 1;
    this.notify();
  }
}

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
