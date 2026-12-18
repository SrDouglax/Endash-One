import type { LocalizedText } from "../data/types";
import { Observable } from "../support/Observable";
import { Formatter } from "./Formatter";
import { LocaleController, type LocalePreference } from "./LocaleController";
import type { LocaleCode } from "./locales";
import type { MessageKey, MessageTree } from "./MessageCatalog";
import { en, type EnglishMessages } from "./messages/en";
import { es } from "./messages/es";
import { ptBR } from "./messages/ptBR";
import { ru } from "./messages/ru";
import { Translator, type MessageParams } from "./Translator";

export type AppMessageKey = MessageKey<EnglishMessages>;

export interface I18nSnapshot {
  readonly locale: LocaleCode;
  readonly preference: LocalePreference;
  readonly revision: number;
  readonly t: (key: AppMessageKey, params?: MessageParams) => string;
  readonly text: (message: LocalizedText) => string;
  readonly format: Formatter;
}

export class I18n extends Observable {
  readonly translator: Translator<AppMessageKey>;
  private snapshotValue: I18nSnapshot;

  constructor(
    readonly locales: LocaleController = new LocaleController(),
    bundles: Readonly<Partial<Record<LocaleCode, MessageTree>>> = { en, es, ru, "pt-BR": ptBR },
  ) {
    super();
    this.translator = new Translator<AppMessageKey>(locales, bundles);
    this.snapshotValue = this.build();
    this.translator.subscribe(() => {
      this.snapshotValue = this.build();
      this.notify();
    });
  }

  readonly getSnapshot = (): I18nSnapshot => this.snapshotValue;

  setPreference(preference: LocalePreference): void {
    this.locales.setPreference(preference);
  }

  registerMessages(locale: LocaleCode | string, messages: MessageTree, namespace: string): void {
    this.translator.register(locale, messages, namespace);
  }

  t(key: AppMessageKey, params?: MessageParams): string {
    return this.translator.t(key, params);
  }

  text(message: LocalizedText): string {
    return this.translator.text(message);
  }

  private build(): I18nSnapshot {
    const snapshot = this.locales.getSnapshot();
    const translator = this.translator;
    return {
      locale: snapshot.locale,
      preference: snapshot.preference,
      revision: translator.getRevision(),
      t: (key, params) => translator.t(key, params),
      text: (message) => translator.text(message),
      format: new Formatter(snapshot.locale),
    };
  }
}

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
