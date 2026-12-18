import type { WorkspaceEvent } from "./events";
import type { AgentId, BudgetPresetId, BudgetUnit, LocalizedText, MessageParam, ResolvedApproval, WorkspaceSnapshot } from "./types";

export interface AttachmentDraft {
  readonly id?: string;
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
  readonly budgetPresetId: BudgetPresetId;
}

export interface ConnectInput {
  readonly from: AgentId;
  readonly to: AgentId;
}

export interface UploadedAttachment {
  readonly id: string;
  readonly name: string;
  readonly kind: "file" | "image";
  readonly size: number;
  readonly mediaType: string;
}

export interface StoredDraft {
  readonly text: string;
  readonly attachments: readonly UploadedAttachment[];
  readonly revision: number;
}

export interface DraftStore {
  load(agentId: AgentId): Promise<StoredDraft>;
  save(agentId: AgentId, text: string, attachmentIds: readonly string[]): Promise<number>;
  clear(agentId: AgentId): Promise<void>;
  revision(agentId: AgentId): number;
  onChanged(listener: (agentId: AgentId, revision: number) => void): Unsubscribe;
}

export interface AttachmentStore {
  upload(agentId: AgentId, file: File): Promise<UploadedAttachment>;
  discard(agentId: AgentId, id: string): Promise<void>;
  content(agentId: AgentId, id: string): Promise<Blob>;
  accepts(agentId: AgentId): readonly string[] | null;
}

export type WorkspaceEventListener = (event: WorkspaceEvent) => void;

export type Unsubscribe = () => void;

export interface WorkspaceCommands {
  sendMessage(input: SendMessageInput): Promise<void>;
  createAgent(input: CreateAgentInput): Promise<AgentId>;
  connect(input: ConnectInput): Promise<void>;
  disconnect(input: ConnectInput): Promise<void>;
  grantBudget(agentId: AgentId, amount: number, unit: BudgetUnit): Promise<void>;
  loadConversationHistory?(agentId: AgentId): Promise<boolean>;
  loadApprovalHistory?(agentId: AgentId, before: number | null, limit: number): Promise<readonly ResolvedApproval[]>;
  approve(approvalId: string): Promise<void>;
  deny(approvalId: string): Promise<void>;
  stop(agentId: AgentId): Promise<void>;
  stopAll(): Promise<void>;
  deleteAgent(agentId: AgentId): Promise<void>;
}

export interface AgentWorkspaceSource extends WorkspaceCommands {
  readonly supportsAttachments?: boolean;
  readonly drafts?: DraftStore;
  readonly attachmentStore?: AttachmentStore;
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

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
