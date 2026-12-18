export type AgentId = string;

export type MessageParam = string | number;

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

export type HarnessId = "claudeCode" | "codex" | "geminiCli" | "opencode" | "acp";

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

export interface CreditBalance {
  readonly granted: number;
  readonly remaining: number;
  readonly spent?: number;
  readonly closed?: boolean;
}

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
  readonly credit: CreditBalance;
  readonly permissionMode: PermissionMode;
  readonly delegationDepth: number;
  readonly contextUsage: number;
  readonly createdAt: number;
  readonly turnOpen?: boolean;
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

export type CreditWindow = "day" | "month" | "sinceStart";

export interface CreditLimit {
  readonly used: number;
  readonly limit: number | null;
  readonly window: CreditWindow;
}

export interface ModelOption {
  readonly model: ModelRef;
  readonly harness: Harness | null;
}

export type CreditPresetId = "small" | "medium" | "large";

export interface CreditPreset {
  readonly id: CreditPresetId;
  readonly credits: number;
}

export interface WorkspaceSnapshot {
  readonly sequence: number;
  readonly mainAgentId: AgentId;
  readonly agents: readonly Agent[];
  readonly links: readonly Link[];
  readonly conversation: readonly ConversationItem[];
  readonly approvals: readonly ApprovalRequest[];
  readonly permissionMode: PermissionMode;
  readonly creditLimit: CreditLimit;
  readonly models: readonly ModelOption[];
  readonly creditPresets: readonly CreditPreset[];
  readonly approvalHistory?: readonly ResolvedApproval[];
}
