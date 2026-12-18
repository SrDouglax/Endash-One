import type { WorkspaceEvent } from "./events";
import type { AgentId, CreditPresetId, LocalizedText, MessageParam, ResolvedApproval, WorkspaceSnapshot } from "./types";

export interface AttachmentDraft {
  readonly name: string;
  readonly kind: "file" | "image" | "folder";
  readonly size: number | null;
  readonly path: string | null;
}

export interface SendMessageInput {
  readonly to: AgentId;
  readonly text: string;
  readonly attachments: readonly AttachmentDraft[];
}

export interface CreateAgentInput {
  readonly parentId: AgentId;
  readonly name: string;
  readonly modelId: string;
  readonly folder: string | null;
  readonly creditPresetId: CreditPresetId;
}

export interface ConnectInput {
  readonly from: AgentId;
  readonly to: AgentId;
}

export type WorkspaceEventListener = (event: WorkspaceEvent) => void;

export type Unsubscribe = () => void;

export interface WorkspaceCommands {
  sendMessage(input: SendMessageInput): Promise<void>;
  createAgent(input: CreateAgentInput): Promise<AgentId>;
  connect(input: ConnectInput): Promise<void>;
  disconnect(input: ConnectInput): Promise<void>;
  grantCredits(agentId: AgentId, credits: number): Promise<void>;
  loadApprovalHistory?(agentId: AgentId, before: number | null, limit: number): Promise<readonly ResolvedApproval[]>;
  approve(approvalId: string): Promise<void>;
  deny(approvalId: string): Promise<void>;
  stop(agentId: AgentId): Promise<void>;
  stopAll(): Promise<void>;
  deleteAgent(agentId: AgentId): Promise<void>;
}

export interface AgentWorkspaceSource extends WorkspaceCommands {
  readonly supportsAttachments?: boolean;
  loadSnapshot(): Promise<WorkspaceSnapshot>;
  subscribe(listener: WorkspaceEventListener): Unsubscribe;
  dispose(): void;
}

export class WorkspaceCommandError extends Error implements LocalizedText {
  readonly key: string;
  readonly params: Readonly<Record<string, MessageParam>>;
  readonly fallback: string;

  constructor(message: LocalizedText) {
    super(message.fallback ?? message.key);
    this.name = "WorkspaceCommandError";
    this.key = message.key;
    this.params = message.params ?? {};
    this.fallback = message.fallback ?? message.key;
  }
}
