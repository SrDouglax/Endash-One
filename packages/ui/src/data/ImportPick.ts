import type { ImportItem, ImportRequest } from "./ServicesSource";

export class ImportPick {
  private constructor(
    readonly kinds: ReadonlySet<string>,
    readonly ids: ReadonlySet<string>,
  ) {}

  static everything(counts: Readonly<Record<string, number>>): ImportPick {
    return new ImportPick(new Set(Object.keys(counts).filter((kind) => (counts[kind] ?? 0) > 0)), new Set());
  }

  has(item: ImportItem): boolean {
    return this.kinds.has(item.kind) || this.ids.has(item.id);
  }

  chosen(kind: string, loaded: readonly ImportItem[], total: number): number {
    if (this.kinds.has(kind)) return total;
    return loaded.filter((item) => this.ids.has(item.id)).length;
  }

  withKind(kind: string, loaded: readonly ImportItem[], on: boolean): ImportPick {
    const kinds = new Set(this.kinds);
    const ids = new Set(this.ids);
    for (const item of loaded) ids.delete(item.id);
    if (on) kinds.add(kind);
    else kinds.delete(kind);
    return new ImportPick(kinds, ids);
  }

  withItem(item: ImportItem, loaded: readonly ImportItem[], on: boolean): ImportPick {
    const kinds = new Set(this.kinds);
    const ids = new Set(this.ids);
    if (kinds.has(item.kind)) {
      kinds.delete(item.kind);
      for (const entry of loaded) ids.add(entry.id);
    }
    if (on) ids.add(item.id);
    else ids.delete(item.id);
    return new ImportPick(kinds, ids);
  }

  isEmpty(): boolean {
    return this.kinds.size === 0 && this.ids.size === 0;
  }

  request(counts: Readonly<Record<string, number>>): ImportRequest {
    const present = Object.keys(counts).filter((kind) => (counts[kind] ?? 0) > 0);
    if (this.ids.size === 0 && present.every((kind) => this.kinds.has(kind))) return {};
    return {
      ...(this.kinds.size > 0 ? { kinds: [...this.kinds] } : {}),
      ...(this.ids.size > 0 ? { itemIds: [...this.ids] } : {}),
    };
  }
}

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
