export type AgentId = string;

export type MessageParam = string | number | LocalizedText;

export interface LocalizedText {
  readonly key: string;
  readonly params?: Readonly<Record<string, MessageParam>>;
  readonly fallback?: string;
}

export type ProviderId =
  | "anthropic"
  | "openai"
  | "google"
  | "openrouter"
  | "opencode"
  | "deepseek"
  | "mistral"
  | "xai"
  | "meta"
  | "qwen"
  | "ollama"
  | "generic";

export type HarnessId = "claudeCode" | "codex" | "antigravity" | "opencode" | "acp";

export type AgentState =
  | "idle"
  | "thinking"
  | "usingTool"
  | "waitingForYou"
  | "delegating"
  | "finishing"
  | "done"
  | "error"
  | "overBudget";

export type PermissionMode = "askEverything" | "readFreely" | "freeInFolder" | "fullAccess";

export type AgentOrigin = "main" | "delegated" | "canvas";

export type ActionKind = "createAgent" | "sendTask" | "returnResult" | "askParent" | "consult";

export interface ModelRef {
  readonly id: string;
  readonly name: string;
  readonly provider: ProviderId;
}

export interface Harness {
  readonly id: HarnessId;
  readonly name: string;
  readonly degraded: readonly LocalizedText[];
}

export type BudgetUnit = "usd" | "percent" | "tokens";

export type BudgetLevel = "normal" | "warning" | "finishNow" | "overBudget";

export interface AgentSpend {
  readonly unit: BudgetUnit | null;
  readonly budget: number | null;
  readonly spent: number | null;
  readonly remaining: number | null;
  readonly closed: boolean;
  readonly level: BudgetLevel;
  readonly usd: number | null;
  readonly percent: number | null;
  readonly estimated: boolean;
  readonly turns: number;
  readonly milliseconds: number;
}

export const NO_SPEND: AgentSpend = {
  unit: null,
  budget: null,
  spent: null,
  remaining: null,
  closed: false,
  level: "normal",
  usd: null,
  percent: null,
  estimated: false,
  turns: 0,
  milliseconds: 0,
};

export interface Agent {
  readonly id: AgentId;
  readonly name: string;
  readonly parentId: AgentId | null;
  readonly origin: AgentOrigin;
  readonly model: ModelRef;
  readonly harness: Harness | null;
  readonly folder: string | null;
  readonly state: AgentState;
  readonly activity: LocalizedText | null;
  readonly spend: AgentSpend;
  readonly permissionMode: PermissionMode;
  readonly delegationDepth: number;
  readonly contextUsage: number;
  readonly createdAt: number;
  readonly turnOpen?: boolean;
  readonly needsModel?: boolean;
}

export interface Link {
  readonly id: string;
  readonly from: AgentId;
  readonly to: AgentId;
}

export type Party = { readonly kind: "user" } | { readonly kind: "agent"; readonly id: AgentId };

export interface Attachment {
  readonly id: string;
  readonly name: string;
  readonly kind: "file" | "image" | "folder";
  readonly size: number | null;
}

export type ConversationKind = "message" | ActionKind | "stopped" | "approved" | "denied";

export interface ConversationItem {
  readonly id: string;
  readonly agentId: AgentId;
  readonly direction: "received" | "sent";
  readonly kind: ConversationKind;
  readonly counterpart: Party | null;
  readonly text: string;
  readonly attachments: readonly Attachment[];
  readonly at: number;
  readonly answer?: boolean;
}

export type ApprovalKind = "writeFile" | "runCommand" | "network" | "readSensitive" | "mergeWork";

export interface ApprovalRequest {
  readonly id: string;
  readonly agentId: AgentId;
  readonly kind: ApprovalKind;
  readonly subject: string;
  readonly reason: LocalizedText | null;
  readonly folder: string | null;
  readonly network?: boolean;
  readonly at: number;
}

export type ApprovalDecision = "approved" | "denied" | "expired";

export interface ResolvedApproval {
  readonly id: string;
  readonly agentId: AgentId;
  readonly kind: ApprovalKind | null;
  readonly subject: string;
  readonly decision: ApprovalDecision;
  readonly requestedAt: number | null;
  readonly resolvedAt: number;
  readonly sequence?: number;
  readonly actor?: DecisionActor;
}

export type DecisionActor = "user" | "parent" | "system";

export interface UsageWindow {
  readonly id: string;
  readonly percent: number;
  readonly minutes: number | null;
  readonly resetAt: number | null;
  readonly limit: number | null;
}

export interface ProviderUsage {
  readonly provider: string;
  readonly kind: "plan" | "api";
  readonly windows: readonly UsageWindow[];
  readonly day: number | null;
  readonly month: number | null;
  readonly estimated: boolean;
  readonly turns: number;
  readonly milliseconds: number;
}

export interface UsageOverview {
  readonly providers: readonly ProviderUsage[];
  readonly presets: BudgetPresets;
  readonly usdDay: number | null;
  readonly usdMonth: number | null;
  readonly paused: boolean;
}

export interface ModelOption {
  readonly model: ModelRef;
  readonly harness: Harness | null;
}

export type BudgetPresetId = "small" | "medium" | "large";

export interface BudgetPresets {
  readonly usd: Readonly<Record<BudgetPresetId, number>>;
  readonly percent: Readonly<Record<BudgetPresetId, number>>;
  readonly tokens: Readonly<Record<BudgetPresetId, number>>;
}

export const DEFAULT_PRESETS: BudgetPresets = {
  usd: { small: 0.1, medium: 0.5, large: 2 },
  percent: { small: 10, medium: 25, large: 50 },
  tokens: { small: 200_000, medium: 1_000_000, large: 5_000_000 },
};

export const EMPTY_USAGE: UsageOverview = { providers: [], presets: DEFAULT_PRESETS, usdDay: null, usdMonth: null, paused: false };

export interface WorkspaceSnapshot {
  readonly sequence: number;
  readonly mainAgentId: AgentId;
  readonly agents: readonly Agent[];
  readonly links: readonly Link[];
  readonly conversation: readonly ConversationItem[];
  readonly approvals: readonly ApprovalRequest[];
  readonly permissionMode: PermissionMode;
  readonly usage: UsageOverview;
  readonly models: readonly ModelOption[];
  readonly approvalHistory?: readonly ResolvedApproval[];
}
