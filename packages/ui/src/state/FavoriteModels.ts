import type { Unsubscribe } from "../data/AgentWorkspaceSource";

export interface FavoriteModelsStore {
  loadFavorites(): Promise<readonly string[]>;
  saveFavorites(ids: readonly string[]): Promise<void>;
  onFavoritesChanged(listener: (ids: readonly string[]) => void): Unsubscribe;
}

const EMPTY: readonly string[] = [];

export class FavoriteModels {
  private ids: readonly string[] = EMPTY;
  private readonly listeners = new Set<() => void>();
  private detach: Unsubscribe = () => undefined;

  constructor(private readonly store: FavoriteModelsStore | null) {}

  start(): void {
    this.stop();
    const store = this.store;
    if (!store) return;
    this.detach = store.onFavoritesChanged((ids) => this.set(ids));
    void store
      .loadFavorites()
      .then((ids) => this.set(ids))
      .catch(() => undefined);
  }

  stop(): void {
    this.detach();
    this.detach = () => undefined;
  }

  readonly subscribe = (listener: () => void): Unsubscribe => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly getSnapshot = (): readonly string[] => this.ids;

  has(id: string): boolean {
    return this.ids.includes(id);
  }

  toggle(id: string): void {
    const previous = this.ids;
    const next = previous.includes(id) ? previous.filter((value) => value !== id) : [...previous, id];
    this.set(next);
    if (!this.store) return;
    void this.store.saveFavorites(next).catch(() => this.set(previous));
  }

  private set(ids: readonly string[]): void {
    if (ids.length === this.ids.length && ids.every((id, index) => id === this.ids[index])) return;
    this.ids = ids.length === 0 ? EMPTY : [...ids];
    for (const listener of this.listeners) listener();
  }
}

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
