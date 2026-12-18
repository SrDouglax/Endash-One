import type { ImportItem as ProtocolImportItem, MemoryRecord, ServerConfig, UsageLimits } from "@endash/protocol";
import type { Unsubscribe } from "../AgentWorkspaceSource";
import type {
  ChangeItem,
  Checkpoint,
  EmbeddingSettings,
  FeatureItem,
  FeedbackBundle,
  ImportProgressListener,
  ImportReport,
  ImportRequest,
  ImportSource,
  McpCandidate,
  McpImportSource,
  McpServer,
  McpTransport,
  MemoryEntry,
  MemoryRevision,
  PluginItem,
  Policy,
  ServicesListener,
  ServicesSource,
  ServicesTopic,
  SkillItem,
  TelemetryStatus,
  UsageSettings,
  UsageStatusView,
  ThemeList,
  Worktree,
} from "../ServicesSource";
import type { AgentId, PermissionMode } from "../types";
import { UsageMapper } from "./UsageMapper";
import type { BackendConnection, BackendEventEnvelope } from "./BackendConnection";
import { WorkspaceCommandError } from "../AgentWorkspaceSource";
import { ModelDirectory } from "./ModelDirectory";
import { BACKEND_MODES } from "./ProtocolWorkspaceSource";
import { isSettingsConflict, noteNewer } from "./revisions";

const TOPICS: Readonly<Record<string, ServicesTopic>> = {
  "memory.changed": "memory",
  "memory.rebuilt": "memory",
  "workspace.changed": "worktrees",
  "checkpoint.created": "checkpoints",
  "checkpoint.restored": "checkpoints",
  "mcp.connected": "mcp",
  "mcp.disconnected": "mcp",
  "plugin.lifecycle": "plugins",
  "theme.selected": "themes",
  "themes.changed": "themes",
  "skills.changed": "skills",
  "feature.changed": "features",
  "history.committed": "history",
  "history.rolled-back": "history",
  "permissions.changed": "policy",
  "agent.updated": "policy",
  "usage.limits": "usage",
  "usage.paused": "usage",
  "usage.confirmed": "usage",
  "usage.window": "usage",
  "usage.state": "usage",
  "memory.embedding": "embedding",
  "telemetry.settings": "telemetry",
};


function time(value: string): number {
  return Date.parse(value) || 0;
}

function transportOf(server: ServerConfig): McpTransport {
  return server.transport === "stdio" ? { kind: "stdio", command: server.command, args: server.args } : { kind: "http", url: server.url };
}

function memory(record: MemoryRecord & { score?: number }): MemoryEntry {
  return {
    id: record.id,
    title: record.title,
    content: record.content,
    updated: time(record.updated),
    importance: record.importance,
    entities: record.entities,
    score: record.score ?? null,
  };
}

export class ProtocolServicesSource implements ServicesSource {
  private readonly listeners = new Set<ServicesListener>();
  private readonly importListeners = new Set<ImportProgressListener>();
  private readonly detach: Unsubscribe;

  constructor(private readonly connection: BackendConnection) {
    this.detach = connection.listen((envelope) => this.receive(envelope));
  }

  async searchMemory(query: string): Promise<readonly MemoryEntry[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];
    return (await this.connection.call("memory.search", { query: trimmed, limit: 50 })).map(memory);
  }

  async recallMemory(id: string): Promise<MemoryEntry | null> {
    const record = await this.connection.call("memory.recall", { id });
    return record ? memory(record) : null;
  }

  async forgetMemory(id: string): Promise<void> {
    await this.connection.call("memory.forget", { id });
  }

  async undoMemory(id: string): Promise<MemoryEntry | null> {
    const record = await this.connection.call("memory.undo", { id });
    return record ? memory(record) : null;
  }

  async memoryHistory(id: string): Promise<readonly MemoryRevision[]> {
    return (await this.connection.call("memory.history", { id })).map((entry) => ({ revision: entry.revision, at: time(entry.timestamp) }));
  }

  async memorySettings(): Promise<EmbeddingSettings | null> {
    const settings = await this.connection.call("memory.settings", {});
    noteNewer(this.connection.revisions, "memory", settings.revision);
    const embedding = settings.embedding;
    return embedding ? { provider: ModelDirectory.displayName(embedding.provider), model: embedding.model, endpoint: embedding.endpoint ?? null } : null;
  }

  async generateInstructions(agentId: AgentId, memoryIds: readonly string[]): Promise<readonly string[]> {
    return this.connection.call("imports.generate", { agentId, memories: [...memoryIds] });
  }

  async listWorktrees(): Promise<readonly Worktree[]> {
    return (await this.connection.call("workspaces.list", {})).map((entry) => ({
      id: entry.id,
      agentId: entry.agentId,
      branch: entry.branch,
      base: entry.base,
      root: entry.root,
      folder: entry.folder,
      state: entry.state,
    }));
  }

  mergeWorktree(id: string): Promise<boolean> {
    return this.connection.call("workspaces.merge", { id });
  }

  async listCheckpoints(agentId: AgentId): Promise<readonly Checkpoint[]> {
    return (await this.connection.call("checkpoints.list", { agentId })).map((entry) => ({
      id: entry.id,
      agentId: entry.agentId,
      path: entry.path,
      existed: entry.existed,
      at: time(entry.timestamp),
    }));
  }

  async undoCheckpoint(id: string, agentId: AgentId): Promise<void> {
    await this.connection.call("checkpoints.undo", { id, agentId });
  }

  async listMcp(): Promise<readonly McpServer[]> {
    return (await this.connection.call("mcp.list", {})).map((entry) => ({ agentId: entry.agentId, name: entry.name, tools: entry.tools }));
  }

  async connectMcp(agentId: AgentId, name: string, transport: McpTransport): Promise<McpServer> {
    const server =
      transport.kind === "stdio"
        ? { transport: "stdio" as const, command: transport.command, args: [...transport.args] }
        : { transport: "http" as const, url: transport.url };
    const result = await this.connection.call("mcp.connect", { agentId, name, server });
    return { agentId: result.agentId, name: result.name, tools: result.tools };
  }

  async disconnectMcp(agentId: AgentId, name: string): Promise<void> {
    await this.connection.call("mcp.disconnect", { agentId, name });
  }

  async importMcp(source: McpImportSource, agentId: AgentId): Promise<readonly McpCandidate[]> {
    return (await this.connection.call("mcp.import", { source, agentId })).map((entry) => ({
      agentId: entry.agentId,
      name: entry.name,
      transport: transportOf(entry.server),
    }));
  }

  async previewImport(source: ImportSource, agentId: AgentId | null, offset?: number): Promise<ImportReport> {
    const report = await this.connection.call("imports.preview", { source, ...(agentId ? { agentId } : {}), ...(offset ? { offset } : {}) });
    return { ...this.report(report), items: report.items, totalItems: report.totalItems, nextOffset: report.nextOffset };
  }

  async runImport(source: ImportSource, agentId: AgentId | null, request: ImportRequest = {}): Promise<ImportReport> {
    return this.report(
      await this.connection.call("imports.run", {
        source,
        ...(agentId ? { agentId } : {}),
        ...(request.itemIds ? { itemIds: [...request.itemIds] } : {}),
        ...(request.kinds ? { kinds: [...request.kinds] as ProtocolImportItem["kind"][] } : {}),
      }),
    );
  }

  async cancelImport(operation: string): Promise<void> {
    await this.connection.call("imports.cancel", { operation });
  }

  watchImports(listener: ImportProgressListener): Unsubscribe {
    this.importListeners.add(listener);
    return () => this.importListeners.delete(listener);
  }

  async listPlugins(): Promise<readonly PluginItem[]> {
    return (await this.connection.call("plugins.list", {})).map((plugin) => ({
      id: plugin.manifest.id,
      name: plugin.manifest.name,
      version: plugin.manifest.version,
      builtin: plugin.builtin,
      enabled: plugin.enabled,
      status: plugin.status,
      reason: plugin.reason ?? null,
    }));
  }

  async setPluginEnabled(id: string, enabled: boolean): Promise<void> {
    await this.connection.call(enabled ? "plugins.enable" : "plugins.disable", { id });
  }

  async reloadPlugin(id: string): Promise<void> {
    await this.connection.call("plugins.reload", { id });
  }

  async uninstallPlugin(id: string): Promise<void> {
    await this.connection.call("plugins.uninstall", { id });
  }

  async installPlugin(path: string): Promise<void> {
    await this.connection.call("plugins.install", { path });
  }

  async listThemes(): Promise<ThemeList> {
    const result = await this.connection.call("themes.list", {});
    return {
      selected: result.selected,
      themes: result.themes.map((theme) => ({
        id: theme.id,
        name: theme.name,
        mode: theme.mode,
        colors: theme.colors,
        fonts: theme.fonts,
        spacing: theme.spacing,
        radii: theme.radii,
        durations: theme.durations,
        easings: theme.easings,
      })),
    };
  }

  async selectTheme(id: string | null): Promise<void> {
    await this.connection.call("themes.select", { id });
  }

  async listSkills(): Promise<readonly SkillItem[]> {
    return this.connection.call("skills.list", {});
  }

  async refreshSkills(): Promise<void> {
    await this.connection.call("skills.refresh", {});
  }

  async setSkillEnabled(id: string, enabled: boolean): Promise<void> {
    await this.connection.call("skills.set", { id, enabled });
  }

  async removeSkill(id: string): Promise<void> {
    await this.connection.call("skills.remove", { id });
  }

  async listFeatures(): Promise<readonly FeatureItem[]> {
    return this.connection.call("features.list", {});
  }

  async setFeature(id: string, enabled: boolean): Promise<void> {
    await this.connection.call("features.set", { id, enabled });
  }

  async listChanges(): Promise<readonly ChangeItem[]> {
    return (await this.connection.call("history.list", {})).map((change) => ({
      revision: change.revision,
      description: change.description,
      at: time(change.timestamp),
    }));
  }

  async rollback(revision: string): Promise<void> {
    await this.connection.call("history.rollback", { revision });
  }

  async sandboxAvailable(): Promise<boolean> {
    const status = await this.connection.call("sandbox.status", {});
    return status.available;
  }

  async getPolicy(): Promise<Policy> {
    const policy = await this.connection.call("permissions.get", {});
    noteNewer(this.connection.revisions, "policy", policy.revision);
    return {
      sensitive: policy.sensitive,
      rules: policy.rules.map((rule) => ({
        agentId: rule.agentId ?? null,
        kind: rule.kind,
        value: rule.value,
        action: rule.action ?? null,
        decision: rule.decision,
      })),
    };
  }

  async setPolicy(policy: Policy): Promise<void> {
    await this.guarded(
      "policy",
      "policy",
      () => this.getPolicy(),
      (revision) =>
        this.connection.call("permissions.set", {
          revision,
          sensitive: [...policy.sensitive],
          rules: policy.rules.map((rule) => ({
            ...(rule.agentId ? { agentId: rule.agentId } : {}),
            kind: rule.kind,
            value: rule.value,
            ...(rule.action ? { action: rule.action } : {}),
            decision: rule.decision,
          })),
        }),
    );
  }

  async setAgentMode(agentId: AgentId, mode: PermissionMode): Promise<void> {
    const key = `agent:${agentId}`;
    const agent = await this.guarded(key, "policy", () => this.readAgents(), (revision) =>
      this.connection.call("permissions.mode", { agentId, mode: BACKEND_MODES[mode], revision }), false);
    this.connection.revisions.note(key, agent.revision);
  }

  async setAgentModel(agentId: AgentId, modelId: string): Promise<void> {
    const selection = ModelDirectory.split(modelId);
    if (!selection) throw new WorkspaceCommandError({ key: "core.commandError.noModels" });
    const key = `agent:${agentId}`;
    const agent = await this.guarded(key, "policy", () => this.readAgents(), (revision) =>
      this.connection.call("agents.update", { agentId, provider: selection.provider, model: selection.model, revision }), false);
    this.connection.revisions.note(key, agent.revision);
  }

  async usageStatus(): Promise<UsageStatusView> {
    const status = await this.connection.call("usage.status", {});
    noteNewer(this.connection.revisions, "limits", status.limits.revision);
    return {
      settings: ProtocolServicesSource.settingsOf(status.limits),
      providers: UsageMapper.providers(status.providers, status.limits),
      meters: status.meters,
      paused: status.paused,
    };
  }

  async configureUsage(settings: Partial<UsageSettings>): Promise<void> {
    const limits = await this.guarded("limits", "usage", () => this.usageStatus(), (revision) =>
      this.connection.call("limits.set", {
        revision,
        ...(settings.usdDay !== undefined || settings.usdMonth !== undefined
          ? { usd: { day: settings.usdDay ?? null, month: settings.usdMonth ?? null } }
          : {}),
        ...(settings.plans ? { plans: settings.plans.map((plan) => ({ ...plan })) } : {}),
        ...(settings.presets ? { presets: { usd: { ...settings.presets.usd }, percent: { ...settings.presets.percent }, tokens: { ...settings.presets.tokens } } } : {}),
      }), false);
    noteNewer(this.connection.revisions, "limits", limits.revision);
  }

  async resumeUsage(): Promise<void> {
    await this.connection.call("usage.confirm", {});
  }

  private static settingsOf(limits: UsageLimits): UsageSettings {
    return { usdDay: limits.usd.day, usdMonth: limits.usd.month, plans: limits.plans, presets: limits.presets };
  }

  async telemetry(): Promise<TelemetryStatus> {
    const status = await this.connection.call("telemetry.status", {});
    noteNewer(this.connection.revisions, "telemetry", status.revision);
    return { enabled: status.enabled, endpoint: status.endpoint, counts: status.counts };
  }

  async setTelemetry(enabled: boolean): Promise<void> {
    const current = await this.telemetry();
    await this.guarded("telemetry", "telemetry", () => this.telemetry(), (revision) =>
      this.connection.call("telemetry.configure", { revision, enabled, endpoint: current.endpoint }),
    );
  }

  createFeedback(description: string, screenshot: string | null, logs: string | null): Promise<FeedbackBundle> {
    return this.connection.call("feedback.create", {
      description,
      logs: logs !== null,
      ...(screenshot ? { screenshot } : {}),
      ...(logs ? { clientLogs: logs } : {}),
    });
  }

  async sendFeedback(id: string): Promise<void> {
    await this.connection.call("feedback.send", { id });
  }

  subscribe(listener: ServicesListener): Unsubscribe {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  dispose(): void {
    this.detach();
    this.listeners.clear();
  }

  private report(report: { source: ImportSource; counts: Record<string, number>; imported: number; skipped: number }): ImportReport {
    return { source: report.source, counts: report.counts, imported: report.imported, skipped: report.skipped, items: [], totalItems: 0, nextOffset: null };
  }

  private async guarded<T>(
    key: string,
    topic: ServicesTopic,
    refresh: () => Promise<unknown>,
    write: (revision: number) => Promise<T>,
    reread = true,
  ): Promise<T> {
    try {
      const result = await write(this.connection.revisions.get(key));
      if (reread) await refresh().catch(() => undefined);
      return result;
    } catch (error) {
      if (isSettingsConflict(error)) {
        this.connection.revisions.forget(key);
        await refresh().catch(() => undefined);
        this.emit(topic);
      }
      throw error;
    }
  }

  private async readAgents(): Promise<void> {
    const graph = await this.connection.call("agents.list", {});
    for (const agent of graph.agents) noteNewer(this.connection.revisions, `agent:${agent.id}`, agent.revision);
  }

  private emit(topic: ServicesTopic): void {
    for (const listener of this.listeners) listener(topic);
  }

  private remember(event: BackendEventEnvelope["event"]): void {
    switch (event.type) {
      case "permissions.changed":
        noteNewer(this.connection.revisions, "policy", event.payload.revision);
        return;
      case "usage.limits":
        noteNewer(this.connection.revisions, "limits", event.payload.revision);
        return;
      case "memory.embedding":
        noteNewer(this.connection.revisions, "memory", event.payload.revision);
        return;
      case "telemetry.settings":
        noteNewer(this.connection.revisions, "telemetry", event.payload.revision);
        return;
      default:
        return;
    }
  }

  private receive({ event, live }: BackendEventEnvelope): void {
    this.remember(event);
    if (!live) return;
    if (event.type === "import.progress") {
      const { operation, source, action, phase, processed, imported, skipped } = event.payload;
      for (const listener of this.importListeners) listener({ operation, source, action, phase, processed, imported, skipped });
    }
    const topic = TOPICS[event.type];
    if (topic) this.emit(topic);
  }
}

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
