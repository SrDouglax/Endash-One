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
      throw this.translate(error);
    }
  }

  close(): void {
    this.client?.close();
    this.client = null;
    this.receivers.clear();
  }

  private async establish(): Promise<void> {
    const connection = typeof this.provider === "function" ? await this.provider() : this.provider;
    const client = this.client ?? new Client(connection, (status) => this.setState(status));
    this.client = client;
    await client.connect().catch(() => this.waitFor("connected"));
    const info = await client.call("server.info", {});
    this.history = info.sequence;
    if (this.history === 0) this.release();
    await client.subscribe(0, (event) => this.dispatch(event));
  }

  private dispatch(event: BackendEvent): void {
    const live = event.sequence > this.history;
    this.reached = event.sequence;
    for (const listener of this.receivers) {
      try {
        listener({ event, live });
      } catch (error) {
        console.error(error);
      }
    }
    if (this.reached >= this.history) this.release();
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
    return new WorkspaceCommandError({ key: "connection.failed", params: { reason: fallback }, fallback });
  }
}
