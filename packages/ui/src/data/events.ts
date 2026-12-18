import type {
  Agent,
  AgentId,
  AgentState,
  ApprovalRequest,
  Attachment,
  CreditBalance,
  CreditLimit,
  ConversationItem,
  CreditPreset,
  Link,
  LocalizedText,
  Party,
  DecisionActor,
  ResolvedApproval,
} from "./types";

export type StopCause = "agent" | "stoppedByYou" | "stoppedByParent" | "stoppedBySystem" | "stopped";

interface EventBase {
  readonly sequence: number;
  readonly at: number;
}

export interface AgentCreatedEvent extends EventBase {
  readonly type: "agentCreated";
  readonly agent: Agent;
  readonly by: Party;
}

export interface AgentUpdatedEvent extends EventBase {
  readonly type: "agentUpdated";
  readonly agent: Agent;
}

export interface LinkRemovedEvent extends EventBase {
  readonly type: "linkRemoved";
  readonly from: AgentId;
  readonly to: AgentId;
}

export interface TaskSentEvent extends EventBase {
  readonly type: "taskSent";
  readonly from: AgentId;
  readonly to: AgentId;
  readonly text: string;
}

export interface ResultReturnedEvent extends EventBase {
  readonly type: "resultReturned";
  readonly from: AgentId;
  readonly to: AgentId;
  readonly text: string;
}

export interface QuestionAskedEvent extends EventBase {
  readonly type: "questionAsked";
  readonly from: AgentId;
  readonly to: AgentId;
  readonly text: string;
}

export interface ConsultedEvent extends EventBase {
  readonly type: "consulted";
  readonly from: AgentId;
  readonly to: AgentId;
  readonly phase: "ask" | "answer";
  readonly text: string;
}

export interface MessageSentEvent extends EventBase {
  readonly type: "messageSent";
  readonly from: Party;
  readonly to: Party;
  readonly text: string;
  readonly attachments: readonly Attachment[];
}

export interface StateChangedEvent extends EventBase {
  readonly type: "stateChanged";
  readonly agentId: AgentId;
  readonly state: AgentState;
  readonly activity: LocalizedText | null;
  readonly cause: StopCause;
}

export interface CreditChangedEvent extends EventBase {
  readonly type: "creditChanged";
  readonly agentId: AgentId;
  readonly credit: CreditBalance;
  readonly contextUsage: number;
}

export interface CreditLimitChangedEvent extends EventBase {
  readonly type: "creditLimitChanged";
  readonly creditLimit: CreditLimit;
}

export interface CreditPresetsChangedEvent extends EventBase {
  readonly type: "creditPresetsChanged";
  readonly presets: readonly CreditPreset[];
}

export interface ApprovalRequestedEvent extends EventBase {
  readonly type: "approvalRequested";
  readonly approval: ApprovalRequest;
}

export interface ConversationPrependedEvent extends EventBase {
  readonly type: "conversationPrepended";
  readonly agentId: AgentId;
  readonly items: readonly ConversationItem[];
}

export interface ApprovalHistoryLoadedEvent extends EventBase {
  readonly type: "approvalHistoryLoaded";
  readonly entries: readonly ResolvedApproval[];
}

export interface ApprovalResolvedEvent extends EventBase {
  readonly type: "approvalResolved";
  readonly approvalId: string;
  readonly decision: "approved" | "denied" | "expired";
  readonly actor?: DecisionActor;
}

export interface LinkCreatedEvent extends EventBase {
  readonly type: "linkCreated";
  readonly link: Link;
}

export interface NoticeRaisedEvent extends EventBase {
  readonly type: "noticeRaised";
  readonly agentId: AgentId | null;
  readonly tone: "info" | "warning" | "error";
  readonly message: LocalizedText;
}

export interface AgentDeletedEvent extends EventBase {
  readonly type: "agentDeleted";
  readonly agentIds: readonly AgentId[];
}

export type WorkspaceEvent =
  | AgentCreatedEvent
  | AgentUpdatedEvent
  | LinkRemovedEvent
  | TaskSentEvent
  | ResultReturnedEvent
  | QuestionAskedEvent
  | ConsultedEvent
  | MessageSentEvent
  | StateChangedEvent
  | CreditChangedEvent
  | CreditLimitChangedEvent
  | CreditPresetsChangedEvent
  | ApprovalRequestedEvent
  | ApprovalResolvedEvent
  | ApprovalHistoryLoadedEvent
  | ConversationPrependedEvent
  | LinkCreatedEvent
  | NoticeRaisedEvent
  | AgentDeletedEvent;

export type WorkspaceEventType = WorkspaceEvent["type"];

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

export type WorkspaceEventDraft = DistributiveOmit<WorkspaceEvent, "sequence" | "at">;
