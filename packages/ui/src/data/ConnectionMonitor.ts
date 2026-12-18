import type { Unsubscribe } from "./AgentWorkspaceSource";

export type ConnectionState = "connecting" | "connected" | "disconnected";

export interface ConnectionMonitor {
  readonly getSnapshot: () => ConnectionState;
  readonly subscribe: (listener: () => void) => Unsubscribe;
}
