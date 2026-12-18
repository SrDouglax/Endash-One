import { Client, type BackendEvent, type Connection, type Method, type Params, type Result, type Status } from "@endash/protocol";
import { Observable } from "../../support/Observable";
import { WorkspaceCommandError, type Unsubscribe } from "../AgentWorkspaceSource";
import type { ConnectionMonitor, ConnectionState } from "../ConnectionMonitor";
import type { MessageParam } from "../types";

export type ConnectionProvider = Connection | (() => Promise<Connection>);

export interface BackendEventEnvelope {
  readonly event: BackendEvent;
  readonly live: boolean;
}

export type BackendListener = (envelope: BackendEventEnvelope) => void;

export type ConnectionSeed = (call: <M extends Method>(method: M, params: Params<M>) => Promise<Result<M>>) => Promise<number>;

export class RevisionBook {
  private readonly values = new Map<string, number>();

  get(key: string): number {
    return this.values.get(key) ?? 0;
  }

  note(key: string, revision: number | undefined): void {
    if (revision === undefined) return;
    this.values.set(key, revision);
  }

  forget(key: string): void {
    this.values.delete(key);
  }
}

interface RemoteError {
  readonly message?: unknown;
  readonly data?: { readonly key?: unknown; readonly params?: unknown };
}

export class BackendConnection extends Observable implements ConnectionMonitor {
  private client: Client | null = null;
  private state: ConnectionState = "connecting";
  private opening: Promise<void> | null = null;
  private history = 0;
  private reached = 0;
  private caught: Promise<void>;
  private release: () => void = () => {};
  private readonly receivers = new Set<BackendListener>();
  private readonly faults = new Set<() => void>();
  private readonly conflicts = new Set<(error: WorkspaceCommandError) => void>();
  private seed: ConnectionSeed | null = null;
  readonly revisions = new RevisionBook();
  private faultQueued = false;

  constructor(private readonly provider: ConnectionProvider) {
    super();
    this.caught = new Promise((resolve) => {
      this.release = resolve;
    });
  }

  readonly getSnapshot = (): ConnectionState => this.state;

  get historySequence(): number {
    return this.history;
  }

  open(): Promise<void> {
    if (!this.opening) {
      this.opening = this.establish().catch((error: unknown) => {
        this.opening = null;
        throw error;
      });
    }
    return this.opening;
  }

  async caughtUp(): Promise<void> {
    await this.open();
    await this.caught;
  }

  seedWith(seed: ConnectionSeed): void {
    this.seed = seed;
  }

  onConflict(listener: (error: WorkspaceCommandError) => void): Unsubscribe {
    this.conflicts.add(listener);
    return () => {
      this.conflicts.delete(listener);
    };
  }

  onFault(listener: () => void): Unsubscribe {
    this.faults.add(listener);
    return () => {
      this.faults.delete(listener);
    };
  }

  listen(listener: BackendListener): Unsubscribe {
    this.receivers.add(listener);
    return () => {
      this.receivers.delete(listener);
    };
  }

  async call<M extends Method>(method: M, params: Params<M>): Promise<Result<M>> {
    await this.open();
    const client = this.client;
    if (!client) throw new WorkspaceCommandError({ key: "connection.offline" });
    try {
      return await client.call(method, params);
    } catch (error) {
      const translated = this.translate(error);
      if (translated.key === "backend.settings.conflict") {
        for (const listener of this.conflicts) listener(translated);
      }
      throw translated;
    }
  }

  close(): void {
    this.client?.close();
    this.client = null;
    this.receivers.clear();
    this.faults.clear();
    this.conflicts.clear();
  }

  private async establish(): Promise<void> {
    try {
      const connection = typeof this.provider === "function" ? await this.provider() : this.provider;
      const client = this.client ?? new Client(connection, (status) => this.setState(status));
      this.client = client;
      await client.connect().catch(() => this.waitFor("connected"));
      const info = await client.call("server.info", {});
      this.history = Math.max(this.history, info.sequence);
      if (this.reached === 0 && this.seed) {
        const start = await this.seed((method, params) => client.call(method, params));
        this.reached = start;
        this.history = Math.max(start, info.sequence);
      }
      if (this.reached >= this.history) this.release();
      await client.subscribe(this.reached, (event) => this.dispatch(event));
    } catch (error) {
      throw this.translate(error);
    }
  }

  private dispatch(event: BackendEvent): void {
    if (event.sequence <= this.reached) return;
    const age = Date.now() - (Date.parse(event.timestamp) || Date.now());
    const live = event.sequence > this.history && age < 15_000;
    this.reached = event.sequence;
    let failed = false;
    for (const listener of this.receivers) {
      try {
        listener({ event, live });
      } catch (error) {
        failed = true;
        console.error(error);
      }
    }
    if (this.reached >= this.history) this.release();
    if (failed) this.fault();
  }

  private fault(): void {
    if (this.faultQueued) return;
    this.faultQueued = true;
    setTimeout(() => {
      this.faultQueued = false;
      for (const listener of this.faults) listener();
    }, 0);
  }

  private waitFor(target: ConnectionState): Promise<void> {
    return new Promise((resolve) => {
      if (this.state === target) {
        resolve();
        return;
      }
      const stop = this.subscribe(() => {
        if (this.state !== target) return;
        stop();
        resolve();
      });
    });
  }

  private setState(status: Status): void {
    if (status === this.state) return;
    this.state = status;
    this.notify();
  }

  private translate(error: unknown): WorkspaceCommandError {
    if (error instanceof WorkspaceCommandError) return error;
    const remote = (typeof error === "object" && error ? error : {}) as RemoteError;
    const key = typeof remote.data?.key === "string" ? remote.data.key : typeof remote.message === "string" ? remote.message : "";
    const params: Record<string, MessageParam> = {};
    const raw = remote.data?.params;
    if (raw && typeof raw === "object") {
      for (const [name, value] of Object.entries(raw)) {
        if (typeof value === "string" || typeof value === "number") params[name] = value;
      }
    }
    if (/^[a-z][\w.]*$/i.test(key) && key.includes(".")) {
      return new WorkspaceCommandError({ key: `backend.${key}`, params, fallback: key });
    }
    const fallback = error instanceof Error ? error.message : String(error);
    if (fallback === "Disconnected" || fallback === "Connection closed") return new WorkspaceCommandError({ key: "connection.offline" });
    if (error instanceof Error && error.name === "ZodError") return new WorkspaceCommandError({ key: "connection.invalidInput", fallback });
    return new WorkspaceCommandError({ key: "connection.failed", params: { reason: fallback }, fallback });
  }
}

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
