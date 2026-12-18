import { Handle, Position, useReactFlow, type Node, type NodeProps } from "@xyflow/react";
import { ChevronDown, ChevronsDown, ChevronsUp, Folder, Square } from "lucide-react";
import { EASE_IN, EASE_OUT, SETTLE, SNAP } from "../../motion/presets";
import { AnimatePresence, motion } from "motion/react";
import { memo, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { NodeMotion, useLanding, useNodePress, type NodeEntry, type Reach } from "./NodeMotion";
import { useBottomAnchor } from "./useBottomAnchor";
import type { Agent, AgentId } from "../../data/types";
import { BrandIcon } from "../../icons/BrandIcon";
import { PROVIDER_MARKS } from "../../icons/brandMarks";
import { TreeNavigator } from "../../layout/TreeNavigator";
import { useI18n, useOnboarding, useRuntime, useThemeSnapshot, useView, useWorkspace } from "../../runtime/context";
import { AgentGraph } from "../../state/AgentGraph";
import { SpendView } from "../../support/SpendView";
import { SpendFigure, describeSpend } from "../common/SpendFigure";
import { shortFolder } from "../../support/paths";
import { Composer } from "../composer/Composer";
import { StatusLine } from "../status/StatusLine";
import { useCanvasApi } from "./CanvasContext";
import { NodeModelSwitch } from "./NodeModelSwitch";
import { NodeReply, ReplyText, useLatestReply, useLatestReplySource } from "./NodeReply";
import { ProviderCompanies } from "../../data/providerCompanies";

export interface AgentNodeData extends Record<string, unknown> {
  readonly agentId: AgentId;
  readonly departing: boolean;
  readonly hiddenCount: number;
  readonly depth: number;
  readonly setSize: number;
  readonly posInSet: number;
  readonly hasChildren: boolean;
  readonly expanded: boolean;
  readonly isMain: boolean;
  readonly entry: NodeEntry;
  readonly exit: Reach | null;
}

export type AgentFlowNode = Node<AgentNodeData, "agent">;
export type CompactFlowNode = Node<AgentNodeData, "compact">;
export type MainFlowNode = Node<AgentNodeData, "main">;

function useAgent(agentId: AgentId): Agent | undefined {
  const live = useWorkspace((state) => state.agents[agentId]);
  const departing = useView((state) => state.departing[agentId]);
  return live ?? departing;
}

function useNodeFlags(agentId: AgentId) {
  const selected = useView((state) => state.selectedAgentId === agentId);
  const highlighted = useView((state) => state.highlightedAgentId === agentId);
  const focusTarget = useView((state) => state.focusedAgentId);
  const mainAgentId = useWorkspace((state) => state.mainAgentId);
  const pendingApprovals = useWorkspace(
    (state) => state.approvals.filter((approval) => approval.agentId === agentId).length,
  );
  const connecting = useView((state) => state.connectingFrom);
  const tabbable = focusTarget ? focusTarget === agentId : mainAgentId === agentId;
  return { selected, highlighted, tabbable, pendingApprovals, connecting };
}

function useNodeKeys(agentId: AgentId, isMain: boolean) {
  const runtime = useRuntime();
  const canvas = useCanvasApi();
  return (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    if (TreeNavigator.isNavigationKey(event.key)) {
      event.preventDefault();
      canvas.navigate(agentId, event.key);
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      const connectingFrom = runtime.view.state.connectingFrom;
      if (connectingFrom) void runtime.controller.connect(connectingFrom, agentId);
      else runtime.view.select(agentId);
      return;
    }
    if ((event.key === "Delete" || event.key === "Backspace") && !isMain) {
      event.preventDefault();
      runtime.view.requestDelete(agentId);
      return;
    }
    if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
      event.preventDefault();
      canvas.openActions(agentId, event.currentTarget.getBoundingClientRect());
    }
  };
}

function AgentNodeView({ data, dragging }: NodeProps<AgentFlowNode>) {
  const agent = useAgent(data.agentId);
  const { t, text, format } = useI18n();
  const runtime = useRuntime();
  const { tokens } = useThemeSnapshot();
  const flags = useNodeFlags(data.agentId);
  const onKeyDown = useNodeKeys(data.agentId, data.isMain);
  const reply = useLatestReply(data.agentId);
  const veiled = useOnboarding((state) => state.open);
  const arriving = useArrival();
  const entry = useRef(data.entry).current;
  const press = useNodePress();
  const landing = useLanding(Boolean(dragging));
  const [settled, setSettled] = useState(false);
  if (!agent) return null;

  const provider = PROVIDER_MARKS[agent.model.provider];
  const credit = SpendView.of(agent);
  const overBudget = credit.overBudget;
  const stateLabel = t(`state.${agent.state}`);
  const activity = agent.activity ? text(agent.activity) : null;
  const active = AgentGraph.isBusy(agent);
  const componentS = tokens.motion.durationComponent / 1000;
  const motionPlan = new NodeMotion({
    main: data.isMain,
    entry,
    exit: data.exit,
    departing: data.departing,
    veiled,
    pressed: press.pressed,
    lifted: Boolean(dragging),
    settled,
    arrivalDelay: arriving ? arrival(data.isMain, data.depth) : 0,
    componentS,
    easeOut: tokens.motion.easeOut,
    easeIn: tokens.motion.easeIn,
  });
  const label = [
    agent.name,
    agent.model.name,
    agent.harness ? text(ProviderCompanies.harnessConnection(agent.harness)) : null,
    activity ? `${stateLabel}, ${activity}` : stateLabel,
    reply || null,
    overBudget ? t("state.overBudget") : describeSpend(agent, t, format).label,
    agent.folder ? t("node.folder", { folder: agent.folder }) : null,
    flags.pendingApprovals > 0 ? t("node.approvalsWaiting", { count: flags.pendingApprovals }) : null,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <motion.div
      className="ed-node"
      data-agent-id={agent.id}
      data-state={agent.state}
      data-main={data.isMain || undefined}
      data-selected={flags.selected || undefined}
      data-highlighted={flags.highlighted || undefined}
      data-approval={flags.pendingApprovals > 0 || undefined}
      data-connecting={flags.connecting ? (flags.connecting === agent.id ? "source" : "target") : undefined}
      role="treeitem"
      aria-label={label}
      aria-level={data.depth + 1}
      aria-setsize={data.setSize}
      aria-posinset={data.posInSet}
      aria-selected={flags.selected}
      aria-expanded={data.hasChildren ? data.expanded : undefined}
      data-lifted={dragging || undefined}
      data-landing={landing || undefined}
      tabIndex={flags.tabbable ? 0 : -1}
      onKeyDown={onKeyDown}
      onFocus={() => runtime.view.focus(agent.id)}
      onPointerDown={press.onPointerDown}
      style={{ transformOrigin: motionPlan.origin() }}
      initial={motionPlan.initial()}
      animate={motionPlan.animate()}
      transition={motionPlan.transition()}
      onAnimationComplete={() => {
        if (!settled && !veiled && !data.departing) setSettled(true);
      }}
    >
      <Handle id="in" type="target" position={Position.Top} className="ed-handle ed-handle--anchor" isConnectable={false} />
      <span className="ed-node__ring" aria-hidden="true" />
      <span className="ed-node__halo" aria-hidden="true" />
      <div className="ed-node__header ed-drag-handle">
        <span className="ed-node__provider">
          <BrandIcon mark={provider} size={20} />
        </span>
        <div className="ed-node__titles">
          <span className="ed-node__name" title={agent.name}>
            {agent.name}
          </span>
          <NodeModelSwitch agent={agent} />
        </div>
      </div>
      <NodeStatus state={agent.state} size="sm" label={stateLabel} activity={activity} />
      <LatestReply text={reply} />
      <div className="ed-node__footer">
        <span className="ed-node__folder" title={agent.folder ?? t("node.noFolder")}>
          <Folder aria-hidden="true" />
          <span>{agent.folder ? shortFolder(agent.folder) : t("node.noFolder")}</span>
        </span>
        {data.hiddenCount > 0 ? <span className="ed-chip ed-chip--arrive">{t("node.hidden", { count: data.hiddenCount })}</span> : null}
        <SpendFigure agent={agent} className="ed-node__credit" />
      </div>
      <div className="ed-node__tools">
        <AnimatePresence initial={false}>
          {active ? (
            <motion.button
              key="stop"
              type="button"
              className="ed-node__tool nodrag"
              aria-label={t("node.stop", { name: agent.name })}
              data-tooltip={t("node.stop", { name: agent.name })}
              data-tooltip-side="top"
              tabIndex={-1}
              initial={{ opacity: 0, scale: 0.6 }}
              animate={{ opacity: 1, scale: 1, transition: { opacity: { duration: 0.12, ease: EASE_OUT }, scale: SNAP } }}
              exit={{ opacity: 0, scale: 0.8, transition: { duration: 0.1, ease: EASE_IN } }}
              whileTap={{ scale: 0.86, transition: { duration: 0.09, ease: EASE_OUT } }}
              onClick={(event) => {
                event.stopPropagation();
                void runtime.controller.stopAgent(agent.id);
              }}
            >
              <Square aria-hidden="true" />
            </motion.button>
          ) : null}
        </AnimatePresence>
      </div>
      {data.hasChildren ? (
        <button
          type="button"
          className="ed-node__branch nodrag"
          aria-label={data.expanded ? t("node.collapse") : t("node.expand")}
          data-tooltip={data.expanded ? t("node.collapse") : t("node.expand")}
          data-tooltip-side="bottom"
          tabIndex={-1}
          onClick={(event) => {
            event.stopPropagation();
            runtime.view.setBranchMode(agent.id, data.expanded ? "collapsed" : "expanded");
          }}
        >
          <ChevronDown className="ed-node__chevron" data-open={data.expanded || undefined} aria-hidden="true" />
        </button>
      ) : null}
      <Handle id="out" type="source" position={Position.Bottom} className="ed-handle ed-handle--anchor" isConnectable={false} />
      <Handle id="link" type="source" position={Position.Right} className="ed-handle ed-handle--link" isConnectableStart />
    </motion.div>
  );
}

function CompactNodeView({ data }: NodeProps<CompactFlowNode>) {
  const agent = useAgent(data.agentId);
  const { t } = useI18n();
  const runtime = useRuntime();
  const { tokens } = useThemeSnapshot();
  const flags = useNodeFlags(data.agentId);
  const onKeyDown = useNodeKeys(data.agentId, data.isMain);
  const veiled = useOnboarding((state) => state.open);
  const entry = useRef(data.entry).current;
  const press = useNodePress();
  const [settled, setSettled] = useState(false);
  if (!agent) return null;
  const motionPlan = new NodeMotion({
    main: false,
    entry,
    exit: data.exit,
    departing: data.departing,
    veiled,
    pressed: press.pressed,
    lifted: false,
    settled,
    arrivalDelay: 0,
    componentS: tokens.motion.durationComponent / 1000,
    easeOut: tokens.motion.easeOut,
    easeIn: tokens.motion.easeIn,
  });
  const stateLabel = t(`state.${agent.state}`);
  return (
    <motion.div
      className="ed-node ed-node--compact"
      data-agent-id={agent.id}
      data-state={agent.state}
      data-selected={flags.selected || undefined}
      data-highlighted={flags.highlighted || undefined}
      data-approval={flags.pendingApprovals > 0 || undefined}
      role="treeitem"
      aria-label={`${agent.name}, ${agent.model.name}, ${stateLabel}`}
      aria-level={data.depth + 1}
      aria-setsize={data.setSize}
      aria-posinset={data.posInSet}
      aria-selected={flags.selected}
      tabIndex={flags.tabbable ? 0 : -1}
      onKeyDown={onKeyDown}
      onFocus={() => runtime.view.focus(agent.id)}
      onPointerDown={press.onPointerDown}
      style={{ transformOrigin: motionPlan.origin() }}
      initial={motionPlan.initial()}
      animate={motionPlan.animate()}
      transition={motionPlan.transition()}
      onAnimationComplete={() => {
        if (!settled && !veiled && !data.departing) setSettled(true);
      }}
    >
      <Handle id="in" type="target" position={Position.Top} className="ed-handle ed-handle--anchor" isConnectable={false} />
      <span className="ed-node__ring" aria-hidden="true" />
      <BrandIcon mark={PROVIDER_MARKS[agent.model.provider]} size={14} />
      <span className="ed-node__name">{agent.name}</span>
      <StatusLine state={agent.state} size="sm" />
      <SpendFigure agent={agent} className="ed-node__credit" />
      <Handle id="out" type="source" position={Position.Bottom} className="ed-handle ed-handle--anchor" isConnectable={false} />
      <Handle id="link" type="source" position={Position.Right} className="ed-handle ed-handle--anchor" isConnectable={false} />
    </motion.div>
  );
}

function MainNodeView({ data, positionAbsoluteY, dragging }: NodeProps<MainFlowNode>) {
  const anchorRef = useBottomAnchor<HTMLDivElement>(positionAbsoluteY);
  const agent = useAgent(data.agentId);
  const { t, text, format } = useI18n();
  const runtime = useRuntime();
  const { tokens } = useThemeSnapshot();
  const flags = useNodeFlags(data.agentId);
  const onKeyDown = useNodeKeys(data.agentId, true);
  const arriving = useArrival();
  const reply = useLatestReplySource(data.agentId);
  const press = useNodePress();
  const dropping = useLanding(Boolean(dragging));
  const [settled, setSettled] = useState(false);
  const [replyOpen, setReplyOpen] = useState(false);
  const keepTop = useTopRoom(anchorRef, tokens.motion.durationComponent);
  if (!agent) return null;
  const landing = arriving ? arrival(true, 0) : 0;
  const lift = dragging ? 1.008 : press.pressed ? 0.992 : 1;
  const stateLabel = t(`state.${agent.state}`);
  const activity = agent.activity ? text(agent.activity) : null;
  return (
    <motion.div
      ref={anchorRef}
      className="ed-node ed-node--main"
      data-agent-id={agent.id}
      data-state={agent.state}
      data-main
      data-selected={flags.selected || undefined}
      data-highlighted={flags.highlighted || undefined}
      data-approval={flags.pendingApprovals > 0 || undefined}
      data-connecting={flags.connecting ? (flags.connecting === agent.id ? "source" : "target") : undefined}
      role="treeitem"
      aria-label={[agent.name, agent.model.name, activity ? `${stateLabel}, ${activity}` : stateLabel, ReplyText.plain(reply)].filter(Boolean).join(", ")}
      aria-level={1}
      aria-setsize={data.setSize}
      aria-posinset={data.posInSet}
      aria-selected={flags.selected}
      aria-expanded={data.hasChildren ? data.expanded : undefined}
      tabIndex={flags.tabbable ? 0 : -1}
      onKeyDown={onKeyDown}
      onFocus={(event) => {
        if (event.target === event.currentTarget) runtime.view.focus(agent.id);
      }}
      data-lifted={dragging || undefined}
      data-landing={dropping || undefined}
      onPointerDown={press.onPointerDown}
      initial={{ opacity: 0, scale: 0.97, y: 8 }}
      animate={{ opacity: 1, scale: lift, y: 0 }}
      transition={
        settled
          ? { scale: dragging ? SNAP : press.pressed ? { duration: 0.09, ease: EASE_OUT } : SETTLE, default: SNAP }
          : {
              opacity: { duration: tokens.motion.durationComponent / 1000, ease: tokens.motion.easeOut, delay: landing },
              default: { ...SETTLE, delay: landing },
            }
      }
      onAnimationComplete={() => {
        if (!settled) setSettled(true);
      }}
    >
      <Handle id="in" type="target" position={Position.Top} className="ed-handle ed-handle--anchor" isConnectable={false} />
      <span className="ed-node__ring" aria-hidden="true" />
      <span className="ed-node__halo" aria-hidden="true" />
      <div className="ed-node__header ed-drag-handle">
        <span className="ed-node__provider">
          <BrandIcon mark={PROVIDER_MARKS[agent.model.provider]} size={24} />
        </span>
        <div className="ed-node__titles">
          <span className="ed-node__name">{agent.name}</span>
          <NodeModelSwitch agent={agent} />
        </div>
        <SpendFigure agent={agent} className="ed-node__credit" />
      </div>
      <NodeStatus state={agent.state} size="md" label={stateLabel} activity={activity} />
      <LatestReply
        text={reply}
        follow
        open={replyOpen}
        onToggle={() => {
          if (!replyOpen) keepTop();
          setReplyOpen(!replyOpen);
        }}
        toggleLabel={replyOpen ? t("node.collapseReply") : t("node.expandReply")}
      />
      <div className="ed-node__composer nodrag nopan nowheel">
        <Composer agentId={agent.id} variant="node" />
      </div>
      {data.hasChildren ? (
        <button
          type="button"
          className="ed-node__branch nodrag"
          aria-label={data.expanded ? t("node.collapse") : t("node.expand")}
          data-tooltip={data.expanded ? t("node.collapse") : t("node.expand")}
          data-tooltip-side="bottom"
          tabIndex={-1}
          onClick={(event) => {
            event.stopPropagation();
            runtime.view.setBranchMode(agent.id, data.expanded ? "collapsed" : "expanded");
          }}
        >
          <ChevronDown className="ed-node__chevron" data-open={data.expanded || undefined} aria-hidden="true" />
        </button>
      ) : null}
      <Handle id="out" type="source" position={Position.Bottom} className="ed-handle ed-handle--anchor" isConnectable={false} />
      <Handle id="link" type="source" position={Position.Right} className="ed-handle ed-handle--link" isConnectableStart />
    </motion.div>
  );
}

export const MainNode = memo(MainNodeView);

const SWAP_IN = { opacity: 0, y: 12 };
const SWAP_SHOWN = { opacity: 1, y: 0, transition: { duration: 0.2, ease: EASE_OUT, delay: 0.07 } };
const SWAP_OUT = { opacity: 0, y: -12, transition: { duration: 0.1, ease: EASE_IN } };

interface NodeStatusProps {
  readonly state: Agent["state"];
  readonly size: "sm" | "md";
  readonly label: string;
  readonly activity: string | null;
}

function NodeStatus({ state, size, label, activity }: NodeStatusProps) {
  return (
    <div className="ed-node__status">
      <StatusLine state={state} size={size} />
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span key={state} className="ed-node__state" initial={SWAP_IN} animate={SWAP_SHOWN} exit={SWAP_OUT}>
          {label}
        </motion.span>
      </AnimatePresence>
      <AnimatePresence initial={false} mode="popLayout">
        {activity ? (
          <motion.span key={activity} className="ed-node__activity" title={activity} initial={SWAP_IN} animate={SWAP_SHOWN} exit={SWAP_OUT}>
            {activity}
          </motion.span>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

class ReplyThread {
  private key = 0;
  private last = "";

  next(text: string): number {
    if (!text) {
      if (this.last) this.key += 1;
      this.last = "";
      return this.key;
    }
    const continues = !this.last || text.startsWith(this.last.slice(0, 40)) || text.includes(this.last.slice(-60));
    if (!continues) this.key += 1;
    this.last = text;
    return this.key;
  }
}

function useOverflowMark(text: string) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const host = ref.current;
    const reply = host?.querySelector<HTMLElement>(".ed-node__reply");
    if (!host || !reply) return;
    const mark = () => {
      if (reply.scrollHeight > reply.clientHeight + 1) host.dataset.overflow = "true";
      else delete host.dataset.overflow;
    };
    mark();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(mark);
    observer.observe(reply);
    return () => observer.disconnect();
  }, [text]);
  return ref;
}

const REPLY_OPEN_LINES = 18;
const TOP_ROOM = 24;

function useTopRoom(anchorRef: { readonly current: HTMLElement | null }, duration: number) {
  const flow = useReactFlow();
  return () => {
    const node = anchorRef.current;
    const reply = node?.querySelector<HTMLElement>(".ed-node__reply");
    const stage = node?.closest<HTMLElement>(".react-flow");
    if (!node || !reply || !stage) return;
    const zoom = node.getBoundingClientRect().height / Math.max(1, node.offsetHeight);
    const line = Number.parseFloat(getComputedStyle(reply).lineHeight) || 0;
    const growth = (Math.min(reply.scrollHeight, line * REPLY_OPEN_LINES) - reply.clientHeight) * zoom;
    const shortfall = stage.getBoundingClientRect().top + TOP_ROOM - (node.getBoundingClientRect().top - growth);
    if (growth <= 0 || shortfall <= 0) return;
    const viewport = flow.getViewport();
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    void flow.setViewport({ ...viewport, y: viewport.y + shortfall }, { duration: reduced ? 0 : duration });
  };
}

interface LatestReplyProps {
  readonly text: string;
  readonly follow?: boolean;
  readonly open?: boolean;
  readonly onToggle?: () => void;
  readonly toggleLabel?: string;
}

function LatestReply({ text, follow = false, open = false, onToggle, toggleLabel }: LatestReplyProps) {
  const thread = useRef<ReplyThread | null>(null);
  thread.current ??= new ReplyThread();
  const key = thread.current.next(text);
  const overflowRef = useOverflowMark(text);
  const Toggle = open ? ChevronsDown : ChevronsUp;
  return (
    <AnimatePresence initial={false} mode="popLayout">
      {text ? (
        <motion.div
          key={key}
          ref={overflowRef}
          className="ed-node__latest"
          data-open={open || undefined}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0, transition: { duration: 0.22, ease: EASE_OUT, delay: 0.12 } }}
          exit={{ opacity: 0, transition: { duration: 0.12, ease: EASE_IN } }}
        >
          <NodeReply text={text} follow={follow} />
          {onToggle ? (
            <button
              type="button"
              className="ed-node__reply-toggle nodrag"
              aria-label={toggleLabel}
              aria-expanded={open}
              data-tooltip={toggleLabel}
              data-tooltip-side="left"
              onClick={(event) => {
                event.stopPropagation();
                onToggle();
              }}
            >
              <Toggle size={14} aria-hidden="true" />
            </button>
          ) : null}
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
function useArrival(): boolean {
  const veiled = useOnboarding((state) => state.open);
  const closedAt = useOnboarding((state) => state.closedAt);
  return useRef(veiled || performance.now() - closedAt < 700).current;
}

function arrival(main: boolean, depth: number): number {
  return main ? 0.17 : 0.17 + Math.max(1, Math.min(depth, 3)) * 0.07;
}

export const AgentNode = memo(AgentNodeView);
export const CompactNode = memo(CompactNodeView);
