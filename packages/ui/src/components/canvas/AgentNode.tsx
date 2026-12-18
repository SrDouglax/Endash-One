import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { ChevronDown, ChevronUp, Folder, Square } from "lucide-react";
import { EASE_IN_OUT, SETTLE, SNAP } from "../../motion/presets";
import { motion } from "motion/react";
import { memo, useRef, type KeyboardEvent } from "react";
import { useBottomAnchor } from "./useBottomAnchor";
import type { Agent, AgentId } from "../../data/types";
import { BrandIcon } from "../../icons/BrandIcon";
import { HARNESS_MARKS, PROVIDER_MARKS } from "../../icons/brandMarks";
import { TreeNavigator } from "../../layout/TreeNavigator";
import { useI18n, useOnboarding, useRuntime, useThemeSnapshot, useView, useWorkspace } from "../../runtime/context";
import { AgentGraph } from "../../state/AgentGraph";
import { SpendView } from "../../support/SpendView";
import { SpendFigure, describeSpend } from "../common/SpendFigure";
import { shortFolder } from "../../support/paths";
import { Composer } from "../composer/Composer";
import { StatusLine } from "../status/StatusLine";
import { useCanvasApi } from "./CanvasContext";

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

function AgentNodeView({ data }: NodeProps<AgentFlowNode>) {
  const agent = useAgent(data.agentId);
  const { t, text, format } = useI18n();
  const runtime = useRuntime();
  const { tokens } = useThemeSnapshot();
  const flags = useNodeFlags(data.agentId);
  const onKeyDown = useNodeKeys(data.agentId, data.isMain);
  if (!agent) return null;

  const provider = PROVIDER_MARKS[agent.model.provider];
  const harnessMark = agent.harness ? HARNESS_MARKS[agent.harness.id] : null;
  const credit = SpendView.of(agent);
  const ratio = credit.ratio;
  const overBudget = credit.overBudget;
  const stateLabel = t(`state.${agent.state}`);
  const activity = agent.activity ? text(agent.activity) : null;
  const active = AgentGraph.isBusy(agent);
  const veiled = useOnboarding((state) => state.open);
  const delay = useArrival() ? arrival(data.isMain, data.depth) : 0;
  const componentS = tokens.motion.durationComponent / 1000;
  const label = [
    agent.name,
    agent.model.name,
    agent.harness ? t("harness.via", { name: agent.harness.name }) : null,
    activity ? `${stateLabel}, ${activity}` : stateLabel,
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
      tabIndex={flags.tabbable ? 0 : -1}
      onKeyDown={onKeyDown}
      onFocus={() => runtime.view.focus(agent.id)}
      initial={{ opacity: 0, scale: data.isMain ? 0.86 : 0.92, y: data.isMain ? 0 : -8 }}
      animate={
        data.departing
          ? { opacity: 0, scale: 0.92, y: -8 }
          : veiled
            ? { opacity: 0, scale: data.isMain ? 0.86 : 0.92, y: data.isMain ? 0 : -8 }
            : { opacity: 1, scale: 1, y: 0 }
      }
      transition={
        data.departing
          ? { duration: 0.18, ease: EASE_IN_OUT }
          : veiled
          ? { duration: componentS * 0.8, ease: tokens.motion.easeIn }
          : {
              opacity: { duration: componentS, ease: tokens.motion.easeOut, delay },
              default: { ...(data.isMain ? SETTLE : SNAP), delay },
            }
      }
    >
      <Handle id="in" type="target" position={Position.Top} className="ed-handle ed-handle--anchor" isConnectable={false} />
      <span className="ed-node__halo" aria-hidden="true" />
      <div className="ed-node__header ed-drag-handle">
        <span className="ed-node__provider">
          <BrandIcon mark={provider} size={20} />
        </span>
        <div className="ed-node__titles">
          <span className="ed-node__name" title={agent.name}>
            {agent.name}
          </span>
          <span className="ed-node__model" title={agent.model.name}>
            {agent.model.name}
          </span>
        </div>
        {harnessMark && agent.harness ? (
          <span className="ed-badge ed-node__harness" title={t("harness.via", { name: agent.harness.name })}>
            <BrandIcon mark={harnessMark} size={12} />
            <span>{t("harness.via", { name: agent.harness.name })}</span>
          </span>
        ) : null}
      </div>
      <div className="ed-node__status">
        <StatusLine state={agent.state} size="sm" />
        <span className="ed-node__state">{stateLabel}</span>
        {activity ? (
          <span className="ed-node__activity" title={activity}>
            {activity}
          </span>
        ) : null}
      </div>
      <div className="ed-node__footer">
        <span className="ed-node__folder" title={agent.folder ?? t("node.noFolder")}>
          <Folder aria-hidden="true" />
          <span>{agent.folder ? shortFolder(agent.folder) : t("node.noFolder")}</span>
        </span>
        {data.hiddenCount > 0 ? <span className="ed-chip">{t("node.hidden", { count: data.hiddenCount })}</span> : null}
        <SpendFigure agent={agent} className="ed-node__credit" />
      </div>
      <span className="ed-node__meter" aria-hidden="true">
        <motion.span
          className="ed-node__meter-fill"
          initial={false}
          animate={{ scaleX: ratio }}
          transition={{ duration: componentS, ease: tokens.motion.easeOut }}
          data-low={ratio < 0.2 || undefined}
        />
      </span>
      <div className="ed-node__tools">
        {active ? (
          <button
            type="button"
            className="ed-node__tool nodrag"
            aria-label={t("node.stop", { name: agent.name })}
            data-tooltip={t("node.stop", { name: agent.name })}
            data-tooltip-side="top"
            tabIndex={-1}
            onClick={(event) => {
              event.stopPropagation();
              void runtime.controller.stopAgent(agent.id);
            }}
          >
            <Square aria-hidden="true" />
          </button>
        ) : null}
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
          {data.expanded ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
        </button>
      ) : null}
      <Handle id="out" type="source" position={Position.Bottom} className="ed-handle ed-handle--anchor" isConnectable={false} />
      <Handle id="link" type="source" position={Position.Right} className="ed-handle ed-handle--link" isConnectableStart />
    </motion.div>
  );
}

function CompactNodeView({ data }: NodeProps<CompactFlowNode>) {
  const agent = useAgent(data.agentId);
  const { t, format } = useI18n();
  const runtime = useRuntime();
  const { tokens } = useThemeSnapshot();
  const flags = useNodeFlags(data.agentId);
  const onKeyDown = useNodeKeys(data.agentId, data.isMain);
  if (!agent) return null;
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
      initial={{ opacity: 0, y: -4 }}
      animate={data.departing ? { opacity: 0, y: -6, transition: { duration: 0.18, ease: EASE_IN_OUT } } : { opacity: 1, y: 0 }}
      transition={{ duration: tokens.motion.durationComponent / 1000, ease: tokens.motion.easeOut }}
    >
      <Handle id="in" type="target" position={Position.Top} className="ed-handle ed-handle--anchor" isConnectable={false} />
      <BrandIcon mark={PROVIDER_MARKS[agent.model.provider]} size={14} />
      <span className="ed-node__name">{agent.name}</span>
      <StatusLine state={agent.state} size="sm" />
      <SpendFigure agent={agent} className="ed-node__credit" />
      <Handle id="out" type="source" position={Position.Bottom} className="ed-handle ed-handle--anchor" isConnectable={false} />
      <Handle id="link" type="source" position={Position.Right} className="ed-handle ed-handle--anchor" isConnectable={false} />
    </motion.div>
  );
}

function MainNodeView({ data, positionAbsoluteY }: NodeProps<MainFlowNode>) {
  const anchorRef = useBottomAnchor<HTMLDivElement>(positionAbsoluteY);
  const agent = useAgent(data.agentId);
  const { t, text, format } = useI18n();
  const runtime = useRuntime();
  const { tokens } = useThemeSnapshot();
  const flags = useNodeFlags(data.agentId);
  const onKeyDown = useNodeKeys(data.agentId, true);
  const arriving = useArrival();
  if (!agent) return null;
  const landing = arriving ? arrival(true, 0) : 0;
  const ratio = SpendView.of(agent).ratio;
  const stateLabel = t(`state.${agent.state}`);
  const activity = agent.activity ? text(agent.activity) : null;
  const harnessMark = agent.harness ? HARNESS_MARKS[agent.harness.id] : null;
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
      aria-label={[agent.name, agent.model.name, activity ? `${stateLabel}, ${activity}` : stateLabel].join(", ")}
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
      initial={{ opacity: 0, scale: 0.97, y: 8 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{
        opacity: { duration: tokens.motion.durationComponent / 1000, ease: tokens.motion.easeOut, delay: landing },
        default: { ...SETTLE, delay: landing },
      }}
    >
      <Handle id="in" type="target" position={Position.Top} className="ed-handle ed-handle--anchor" isConnectable={false} />
      <span className="ed-node__halo" aria-hidden="true" />
      <div className="ed-node__header ed-drag-handle">
        <span className="ed-node__provider">
          <BrandIcon mark={PROVIDER_MARKS[agent.model.provider]} size={24} />
        </span>
        <div className="ed-node__titles">
          <span className="ed-node__name">{agent.name}</span>
          <span className="ed-node__model">
            {agent.model.name}
            {harnessMark && agent.harness ? ` ${t("harness.via", { name: agent.harness.name })}` : ""}
          </span>
        </div>
        <SpendFigure agent={agent} className="ed-node__credit" />
      </div>
      <div className="ed-node__status">
        <StatusLine state={agent.state} size="md" />
        <span className="ed-node__state">{stateLabel}</span>
        {activity ? (
          <span className="ed-node__activity" title={activity}>
            {activity}
          </span>
        ) : null}
      </div>
      {agent.folder ? (
        <p className="ed-node__folder ed-node__folder--main" title={agent.folder}>
          <Folder aria-hidden="true" />
          <span className="ed-visually-hidden">{t("node.folder", { folder: agent.folder })}</span>
          <span aria-hidden="true">{shortFolder(agent.folder)}</span>
        </p>
      ) : null}
      <div className="ed-node__composer nodrag nopan nowheel">
        <Composer agentId={agent.id} variant="node" />
      </div>
      <span className="ed-node__meter" aria-hidden="true">
        <motion.span
          className="ed-node__meter-fill"
          initial={false}
          animate={{ scaleX: ratio }}
          transition={{ duration: tokens.motion.durationComponent / 1000, ease: tokens.motion.easeOut }}
          data-low={ratio < 0.2 || undefined}
        />
      </span>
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
          {data.expanded ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
        </button>
      ) : null}
      <Handle id="out" type="source" position={Position.Bottom} className="ed-handle ed-handle--anchor" isConnectable={false} />
      <Handle id="link" type="source" position={Position.Right} className="ed-handle ed-handle--link" isConnectableStart />
    </motion.div>
  );
}

export const MainNode = memo(MainNodeView);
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
