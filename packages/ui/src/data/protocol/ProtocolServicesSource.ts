import type { CreditSettings, MemoryRecord } from "@endash/protocol";
import type { Unsubscribe } from "../AgentWorkspaceSource";
import type {
  ChangeItem,
  Checkpoint,
  CreditSettingsDraft,
  CreditStatus,
  FeatureItem,
  FeedbackBundle,
  ImportReport,
  ImportSource,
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
  ThemeList,
  Worktree,
} from "../ServicesSource";
import type { AgentId, CreditWindow, PermissionMode } from "../types";
import type { BackendConnection, BackendEventEnvelope } from "./BackendConnection";
import { WorkspaceCommandError } from "../AgentWorkspaceSource";
import { ModelDirectory } from "./ModelDirectory";
import { BACKEND_MODES } from "./ProtocolWorkspaceSource";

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
  "credits.settings": "credits",
  "credits.paused": "credits",
  "credits.confirmed": "credits",
  "telemetry.settings": "telemetry",
};

const TO_WINDOW: Readonly<Record<"day" | "month" | "session", CreditWindow>> = { day: "day", month: "month", session: "sinceStart" };
const FROM_WINDOW: Readonly<Record<CreditWindow, "day" | "month" | "session">> = { day: "day", month: "month", sinceStart: "session" };

function time(value: string): number {
  return Date.parse(value) || 0;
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
  private readonly detach: Unsubscribe;
  private prices: CreditSettings["prices"] = {};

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

  async undoCheckpoint(id: string): Promise<void> {
    await this.connection.call("checkpoints.undo", { id });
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

  async previewImport(source: ImportSource, agentId: AgentId | null): Promise<ImportReport> {
    const report = await this.connection.call("imports.preview", { source, ...(agentId ? { agentId } : {}) });
    return { ...this.report(report), items: report.items };
  }

  async runImport(source: ImportSource, agentId: AgentId | null, itemIds?: readonly string[]): Promise<ImportReport> {
    return this.report(
      await this.connection.call("imports.run", { source, ...(agentId ? { agentId } : {}), ...(itemIds ? { itemIds: [...itemIds] } : {}) }),
    );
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
    await this.connection.call("permissions.set", {
      sensitive: [...policy.sensitive],
      rules: policy.rules.map((rule) => ({
        ...(rule.agentId ? { agentId: rule.agentId } : {}),
        kind: rule.kind,
        value: rule.value,
        ...(rule.action ? { action: rule.action } : {}),
        decision: rule.decision,
      })),
    });
  }

  async setAgentMode(agentId: AgentId, mode: PermissionMode): Promise<void> {
    await this.connection.call("permissions.mode", { agentId, mode: BACKEND_MODES[mode] });
  }

  async setAgentModel(agentId: AgentId, modelId: string): Promise<void> {
    const selection = ModelDirectory.split(modelId);
    if (!selection) throw new WorkspaceCommandError({ key: "core.commandError.noModels" });
    await this.connection.call("agents.update", { agentId, provider: selection.provider, model: selection.model });
  }

  async creditStatus(): Promise<CreditStatus> {
    const status = await this.connection.call("credits.status", {});
    this.prices = status.settings.prices;
    return {
      settings: {
        limit: status.settings.limit ? { credits: status.settings.limit.credits, window: TO_WINDOW[status.settings.limit.window] } : null,
        presets: status.settings.presets,
      },
      spent: status.spent,
      paused: status.paused,
      defaultLimit: status.defaultLimit ? { credits: status.defaultLimit.credits, window: TO_WINDOW[status.defaultLimit.window] } : null,
      configured: status.configured,
    };
  }

  async configureCredits(settings: CreditSettingsDraft): Promise<void> {
    await this.connection.call("credits.configure", {
      limit: settings.limit ? { credits: settings.limit.credits, window: FROM_WINDOW[settings.limit.window] } : null,
      presets: { ...settings.presets },
      prices: this.prices,
    });
  }

  async setCreditLimit(limit: CreditSettingsDraft["limit"]): Promise<void> {
    await this.connection.call("credits.setLimit", {
      limit: limit ? { credits: limit.credits, window: FROM_WINDOW[limit.window] } : null,
    });
  }

  async resumeCredits(): Promise<void> {
    await this.connection.call("credits.confirm", {});
  }

  async telemetry(): Promise<TelemetryStatus> {
    const status = await this.connection.call("telemetry.status", {});
    return { enabled: status.enabled, endpoint: status.endpoint, counts: status.counts };
  }

  async setTelemetry(enabled: boolean): Promise<void> {
    const current = await this.connection.call("telemetry.status", {});
    await this.connection.call("telemetry.configure", { enabled, endpoint: current.endpoint });
  }

  createFeedback(description: string, screenshot: string | null): Promise<FeedbackBundle> {
    return this.connection.call("feedback.create", { description, ...(screenshot ? { screenshot } : {}) });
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
    return { source: report.source, counts: report.counts, imported: report.imported, skipped: report.skipped, items: [] };
  }

  private receive({ event, live }: BackendEventEnvelope): void {
    if (!live) return;
    const topic = TOPICS[event.type];
    if (!topic) return;
    for (const listener of this.listeners) listener(topic);
  }
}
