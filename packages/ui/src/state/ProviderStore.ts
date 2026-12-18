import { createStore, type StoreApi } from "zustand/vanilla";
import type { CatalogModel, ProviderEntry, ProviderEvent, ProviderSnapshot } from "../data/ProviderSource";

export interface ProviderState {
  readonly available: boolean;
  readonly status: "idle" | "loading" | "ready" | "failed";
  readonly providers: readonly ProviderEntry[];
  readonly models: readonly CatalogModel[];
  readonly catalogRefreshedAt: number | null;
  readonly catalogRefreshing: boolean;
}

export class ProviderStore {
  readonly api: StoreApi<ProviderState>;

  constructor(available: boolean) {
    this.api = createStore<ProviderState>(() => ({
      available,
      status: "idle",
      providers: [],
      models: [],
      catalogRefreshedAt: null,
      catalogRefreshing: false,
    }));
  }

  get state(): ProviderState {
    return this.api.getState();
  }

  setStatus(status: ProviderState["status"]): void {
    this.api.setState({ status });
  }

  hydrate(snapshot: ProviderSnapshot): void {
    this.api.setState({
      status: "ready",
      providers: [...snapshot.providers],
      models: [...snapshot.models],
      catalogRefreshedAt: snapshot.catalogRefreshedAt,
      catalogRefreshing: snapshot.catalogRefreshing,
    });
  }

  apply(event: ProviderEvent): void {
    switch (event.type) {
      case "providerUpdated": {
        const exists = this.state.providers.some((entry) => entry.id === event.provider.id);
        this.api.setState({
          providers: exists
            ? this.state.providers.map((entry) => (entry.id === event.provider.id ? event.provider : entry))
            : [...this.state.providers, event.provider],
        });
        return;
      }
      case "providersReplaced":
        this.api.setState({ providers: [...event.providers] });
        return;
      case "catalogRefreshing":
        this.api.setState({ catalogRefreshing: true });
        return;
      case "catalogUpdated":
        this.api.setState({
          models: [...event.models],
          catalogRefreshedAt: event.refreshedAt ?? this.state.catalogRefreshedAt,
          catalogRefreshing: false,
        });
        return;
      case "catalogFailed":
      case "catalogSettled":
        this.api.setState({ catalogRefreshing: false });
        return;
    }
  }
}

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
