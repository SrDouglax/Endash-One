export type AppUpdateState =
  | { readonly status: "idle" }
  | { readonly status: "ready"; readonly version: string };

export interface AppUpdates {
  getSnapshot(): AppUpdateState;
  subscribe(listener: () => void): () => void;
  restart(): void;
}
