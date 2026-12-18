import type { Unsubscribe } from "./AgentWorkspaceSource";
import type { AgentId, BudgetPresets, BudgetUnit, PermissionMode, ProviderUsage } from "./types";

export interface MemoryEntry {
  readonly id: string;
  readonly title: string;
  readonly content: string;
  readonly updated: number;
  readonly importance: number;
  readonly entities: readonly string[];
  readonly score: number | null;
}

export interface MemoryRevision {
  readonly revision: string | null;
  readonly at: number;
}

export type WorktreeState = "active" | "pending" | "available" | "merged" | "rejected";

export interface Worktree {
  readonly id: string;
  readonly agentId: AgentId;
  readonly branch: string;
  readonly base: string;
  readonly root: string;
  readonly folder: string;
  readonly state: WorktreeState;
}

export interface Checkpoint {
  readonly id: string;
  readonly agentId: AgentId;
  readonly path: string;
  readonly existed: boolean;
  readonly at: number;
}

export type McpTransport =
  | { readonly kind: "stdio"; readonly command: string; readonly args: readonly string[] }
  | { readonly kind: "http"; readonly url: string };

export interface McpServer {
  readonly agentId: AgentId;
  readonly name: string;
  readonly tools: readonly string[];
}

export type McpImportSource = "claude" | "codex";

export interface McpCandidate {
  readonly agentId: AgentId;
  readonly name: string;
  readonly transport: McpTransport;
}

export interface EmbeddingSettings {
  readonly provider: string;
  readonly model: string;
  readonly endpoint: string | null;
}

export type ImportSource = "claude" | "codex" | "t3";

export interface ImportItem {
  readonly id: string;
  readonly kind: string;
  readonly name: string;
  readonly scope: "home" | "project";
}

export interface ImportReport {
  readonly source: ImportSource;
  readonly counts: Readonly<Record<string, number>>;
  readonly imported: number;
  readonly skipped: number;
  readonly items: readonly ImportItem[];
  readonly totalItems: number;
  readonly nextOffset: number | null;
}

export interface ImportRequest {
  readonly itemIds?: readonly string[];
  readonly kinds?: readonly string[];
}

export interface ImportProgress {
  readonly operation: string;
  readonly source: ImportSource;
  readonly action: "preview" | "run" | "mcp";
  readonly phase: "started" | "running" | "completed" | "cancelled" | "failed" | "timeout";
  readonly processed: number;
  readonly imported: number;
  readonly skipped: number;
}

export type ImportProgressListener = (progress: ImportProgress) => void;

export type PluginStatus = "disabled" | "blocked" | "starting" | "running" | "failed" | "restarting";

export interface PluginItem {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly builtin: boolean;
  readonly enabled: boolean;
  readonly status: PluginStatus;
  readonly reason: string | null;
}

export interface ThemeItem {
  readonly id: string;
  readonly name: string;
  readonly mode: "light" | "dark";
  readonly colors: Readonly<Record<string, string>>;
  readonly fonts: Readonly<Record<string, string>>;
  readonly spacing: Readonly<Record<string, number>>;
  readonly radii: Readonly<Record<string, number>>;
  readonly durations: Readonly<Record<string, number>>;
  readonly easings: Readonly<Record<string, ThemeEasing>>;
}

export type ThemeEasing = "ease" | "ease-in" | "ease-out" | "ease-in-out";

export interface ThemeList {
  readonly selected: string | null;
  readonly themes: readonly ThemeItem[];
}

export interface SkillItem {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly source: "endash" | "claude" | "codex" | "plugin";
  readonly enabled: boolean;
  readonly removable: boolean;
}

export interface FeatureItem {
  readonly id: string;
  readonly enabled: boolean;
}

export interface ChangeItem {
  readonly revision: string;
  readonly description: string;
  readonly at: number;
}

export type PolicyAction = "read" | "write" | "execute" | "network";
export type PolicyDecision = "allow" | "ask" | "deny";
export type PolicyRuleKind = "folder" | "command" | "domain";

export interface PolicyRule {
  readonly agentId: AgentId | null;
  readonly kind: PolicyRuleKind;
  readonly value: string;
  readonly action: PolicyAction | null;
  readonly decision: PolicyDecision;
}

export interface Policy {
  readonly sensitive: readonly string[];
  readonly rules: readonly PolicyRule[];
}

export interface PlanLimit {
  readonly provider: string;
  readonly window: string;
  readonly percent: number;
}

export interface UsageSettings {
  readonly usdDay: number | null;
  readonly usdMonth: number | null;
  readonly plans: readonly PlanLimit[];
  readonly presets: BudgetPresets;
}

export interface UsageMeter {
  readonly provider: string | null;
  readonly window: string;
  readonly unit: BudgetUnit;
  readonly limit: number;
  readonly used: number;
  readonly state: "normal" | "warning" | "paused" | "confirmed";
}

export interface UsageStatusView {
  readonly settings: UsageSettings;
  readonly providers: readonly ProviderUsage[];
  readonly meters: readonly UsageMeter[];
  readonly paused: boolean;
}

export interface TelemetryStatus {
  readonly enabled: boolean;
  readonly endpoint: string | null;
  readonly counts: Readonly<Record<string, number>>;
}

export interface FeedbackBundle {
  readonly id: string;
  readonly folder: string;
}

export type ServicesTopic =
  | "memory"
  | "embedding"
  | "worktrees"
  | "checkpoints"
  | "mcp"
  | "plugins"
  | "themes"
  | "skills"
  | "features"
  | "history"
  | "policy"
  | "usage"
  | "telemetry";

export type ServicesListener = (topic: ServicesTopic) => void;

export interface ServicesSource {
  searchMemory(query: string): Promise<readonly MemoryEntry[]>;
  recallMemory(id: string): Promise<MemoryEntry | null>;
  forgetMemory(id: string): Promise<void>;
  undoMemory(id: string): Promise<MemoryEntry | null>;
  memoryHistory(id: string): Promise<readonly MemoryRevision[]>;
  memorySettings(): Promise<EmbeddingSettings | null>;
  generateInstructions(agentId: AgentId, memoryIds: readonly string[]): Promise<readonly string[]>;
  listWorktrees(): Promise<readonly Worktree[]>;
  mergeWorktree(id: string): Promise<boolean>;
  listCheckpoints(agentId: AgentId): Promise<readonly Checkpoint[]>;
  undoCheckpoint(id: string, agentId: AgentId): Promise<void>;
  listMcp(): Promise<readonly McpServer[]>;
  connectMcp(agentId: AgentId, name: string, transport: McpTransport): Promise<McpServer>;
  disconnectMcp(agentId: AgentId, name: string): Promise<void>;
  importMcp(source: McpImportSource, agentId: AgentId): Promise<readonly McpCandidate[]>;
  previewImport(source: ImportSource, agentId: AgentId | null, offset?: number): Promise<ImportReport>;
  runImport(source: ImportSource, agentId: AgentId | null, request?: ImportRequest): Promise<ImportReport>;
  cancelImport(operation: string): Promise<void>;
  watchImports(listener: ImportProgressListener): Unsubscribe;
  listPlugins(): Promise<readonly PluginItem[]>;
  setPluginEnabled(id: string, enabled: boolean): Promise<void>;
  reloadPlugin(id: string): Promise<void>;
  uninstallPlugin(id: string): Promise<void>;
  installPlugin(path: string): Promise<void>;
  listThemes(): Promise<ThemeList>;
  selectTheme(id: string | null): Promise<void>;
  listSkills(): Promise<readonly SkillItem[]>;
  refreshSkills(): Promise<void>;
  setSkillEnabled(id: string, enabled: boolean): Promise<void>;
  removeSkill(id: string): Promise<void>;
  listFeatures(): Promise<readonly FeatureItem[]>;
  setFeature(id: string, enabled: boolean): Promise<void>;
  listChanges(): Promise<readonly ChangeItem[]>;
  rollback(revision: string): Promise<void>;
  getPolicy(): Promise<Policy>;
  sandboxAvailable(): Promise<boolean>;
  setPolicy(policy: Policy): Promise<void>;
  setAgentMode(agentId: AgentId, mode: PermissionMode): Promise<void>;
  setAgentModel(agentId: AgentId, modelId: string): Promise<void>;
  usageStatus(): Promise<UsageStatusView>;
  configureUsage(settings: Partial<UsageSettings>): Promise<void>;
  resumeUsage(): Promise<void>;
  telemetry(): Promise<TelemetryStatus>;
  setTelemetry(enabled: boolean): Promise<void>;
  createFeedback(description: string, screenshot: string | null, logs: string | null): Promise<FeedbackBundle>;
  sendFeedback(id: string): Promise<void>;
  subscribe(listener: ServicesListener): Unsubscribe;
  dispose(): void;
}
