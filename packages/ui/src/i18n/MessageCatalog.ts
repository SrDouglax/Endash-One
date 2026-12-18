export type PluralCategory = Intl.LDMLPluralRule;

export interface PluralMessage {
  readonly zero?: string;
  readonly one?: string;
  readonly two?: string;
  readonly few?: string;
  readonly many?: string;
  readonly other: string;
}

export type MessageValue = string | PluralMessage;

export interface MessageTree {
  readonly [key: string]: MessageValue | MessageTree;
}

type Leaf = string | PluralMessage;

export type MessageKey<T, Prefix extends string = ""> = {
  [K in keyof T & string]: T[K] extends Leaf
    ? `${Prefix}${K}`
    : MessageKey<T[K], `${Prefix}${K}.`>;
}[keyof T & string];

export type CatalogShape<T> = {
  readonly [K in keyof T]: T[K] extends Leaf ? MessageValue : CatalogShape<T[K]>;
};

export function isPluralMessage(value: MessageValue | MessageTree): value is PluralMessage {
  return typeof value === "object" && typeof (value as PluralMessage).other === "string";
}
