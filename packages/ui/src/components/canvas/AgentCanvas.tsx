import {
  Background,
  ConnectionMode,
  ReactFlow,
  useReactFlow,
  type NodeChangeset,
  type OnConnect,
  type OnConnectEnd,
} from "@xyflow/react";
import { Maximize, Minus, Plus, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent } from "react";
import type { AgentId } from "../../data/types";
import type { LayoutResult, NodeBox, Size } from "../../layout/TreeLayout";
import { TreeNavigator, type NavigationKey } from "../../layout/TreeNavigator";
import { useI18n, useMotionSnapshot, useRuntime, useThemeSnapshot, useView, useWorkspace } from "../../runtime/context";
import { AgentGraph } from "../../state/AgentGraph";
import type { Point, Pulse } from "../../state/ViewStore";
import { Button, IconButton } from "../common/Button";
import type { PulseView } from "./RopeAnimator";
import { ConsultEdge, TreeEdge, type ConsultFlowEdge, type TreeFlowEdge } from "./AgentEdges";
import { AgentNode, CompactNode, MainNode, type AgentFlowNode, type CompactFlowNode, type MainFlowNode } from "./AgentNode";
import { CanvasContext, type CanvasApi } from "./CanvasContext";
import { CanvasMenu } from "./CanvasMenu";
import { EntryPlanner, RopeReach, type NodeEntry } from "./NodeMotion";

type FlowNode = AgentFlowNode | CompactFlowNode | MainFlowNode;
type FlowEdge = TreeFlowEdge | ConsultFlowEdge;

const nodeTypes = { main: MainNode, agent: AgentNode, compact: CompactNode };
const edgeTypes = { tree: TreeEdge, consult: ConsultEdge };

function consultRoute(a: NodeBox | undefined, b: NodeBox | undefined, boxes: ReadonlyMap<AgentId, NodeBox>) {
  if (!a || !b) return { route: "direct" as const };
  const [left, right] = a.x < b.x ? [a, b] : [b, a];
  const top = Math.min(a.y, b.y);
  const bottom = Math.max(a.y + a.height, b.y + b.height);
  let blocked = false;
  let below = Infinity;
  for (const box of boxes.values()) {
    if (box.id === a.id || box.id === b.id) continue;
    const across = box.x < right.x + right.width && box.x + box.width > left.x;
    if (box.x >= left.x + left.width && box.x + box.width <= right.x && box.y < bottom && box.y + box.height > top) blocked = true;
    else if (across && box.y >= bottom) below = Math.min(below, box.y - bottom);
  }
  if (!blocked) return { route: "direct" as const };
  return { route: "under" as const, drop: Math.max(20, Math.min(32, below * 0.8)) };
}

function pulseRoutes(pulses: readonly Pulse[], layout: LayoutResult, graph: AgentGraph) {
  const routes = new Map<string, PulseView[]>();
  const push = (edgeId: string, view: PulseView) => {
    const list = routes.get(edgeId) ?? [];
    list.push(view);
    routes.set(edgeId, list);
  };
  for (const pulse of pulses) {
    const from = layout.anchor(pulse.from);
    const to = layout.anchor(pulse.to);
    if (!from || !to || from === to) continue;
    if (pulse.kind === "consult") {
      push(`consult:${[from, to].sort().join(":")}`, { id: pulse.id, kind: pulse.kind, reverse: from > to, startedAt: pulse.startedAt, answer: pulse.answer });
      continue;
    }
    if (graph.parent(to) === from) push(`tree:${to}`, { id: pulse.id, kind: pulse.kind, reverse: false, startedAt: pulse.startedAt });
    else if (graph.parent(from) === to) push(`tree:${from}`, { id: pulse.id, kind: pulse.kind, reverse: true, startedAt: pulse.startedAt });
  }
  return routes;
}

const CONTROL = "button, a, input, textarea, select, label, [contenteditable], [role='button'], [role='dialog'], [role='menu'], [role='listbox'], [role='combobox'], .nodrag";

function isInsideControl(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(CONTROL) !== null;
}

const REVEAL_TOP = 96;

export function AgentCanvas() {
  const runtime = useRuntime();
  const { t } = useI18n();
  const { reduced } = useMotionSnapshot();
  const { tokens } = useThemeSnapshot();
  const flow = useReactFlow<FlowNode, FlowEdge>();
  const containerRef = useRef<HTMLDivElement>(null);

  const agents = useWorkspace((state) => state.agents);
  const agentOrder = useWorkspace((state) => state.agentOrder);
  const mainAgentId = useWorkspace((state) => state.mainAgentId);
  const links = useWorkspace((state) => state.links);
  const branchModes = useView((state) => state.branchModes);
  const pinned = useView((state) => state.pinned);
  const departing = useView((state) => state.departing);
  const pulses = useView((state) => state.pulses);
  const connectingFrom = useView((state) => state.connectingFrom);
  const selectedAgentId = useView((state) => state.selectedAgentId);

  const [dragging, setDragging] = useState<ReadonlyMap<AgentId, Point>>(new Map());
  const [sizes, setSizes] = useState<ReadonlyMap<AgentId, Size>>(new Map());
  const firstMeasure = useRef(new Set<AgentId>());

  const graphSource = useMemo(() => {
    const merged = { ...departing, ...agents };
    const order = [...agentOrder, ...Object.keys(departing).filter((id) => !agents[id])];
    return { agents: merged, agentOrder: order, mainAgentId };
  }, [agents, agentOrder, departing, mainAgentId]);
  const graph = AgentGraph.of(graphSource);
  const layout = useMemo(
    () => runtime.layout.compute(graph, branchModes, pinned, sizes),
    [runtime, graph, branchModes, pinned, sizes],
  );

  const folding = useFolding(layout.boxes, agents);
  const entries = useEntries(layout, graph, agents, pulses);

  const sizesRef = useRef(sizes);
  sizesRef.current = sizes;
  const mainHeight = useRef<number | null>(null);
  const pinFor = useCallback(
    (id: AgentId, position: Point): Point => {
      if (id !== mainAgentId) return position;
      return { x: position.x, y: position.y + (sizesRef.current.get(id)?.height ?? 0) };
    },
    [mainAgentId],
  );

  useLayoutEffect(() => {
    const targets = new Map<AgentId, Point>();
    for (const [id, box] of layout.boxes) targets.set(id, { x: box.x, y: box.y });
    const immediate = new Set(firstMeasure.current);
    firstMeasure.current.clear();
    const main = mainAgentId ? layout.boxes.get(mainAgentId) : undefined;
    if (main && mainHeight.current !== main.height) {
      immediate.add(main.id);
      mainHeight.current = main.height;
    }
    runtime.animator.update(targets, { animate: !reduced, immediate });
  }, [runtime, layout, reduced, mainAgentId]);

  const frame = useSyncExternalStore(runtime.animator.subscribe, runtime.animator.getSnapshot);

  const focusAgent = useCallback((agentId: AgentId) => {
    runtime.view.focus(agentId);
    requestAnimationFrame(() => {
      containerRef.current?.querySelector<HTMLElement>(`[data-agent-id="${CSS.escape(agentId)}"]`)?.focus({ preventScroll: true });
    });
  }, [runtime]);

  const reveal = useCallback(
    (agentId: AgentId) => {
      const box = layout.boxes.get(agentId);
      const container = containerRef.current;
      if (!box || !container) return;
      const viewport = flow.getViewport();
      const rect = container.getBoundingClientRect();
      const left = box.x * viewport.zoom + viewport.x;
      const top = box.y * viewport.zoom + viewport.y;
      const right = left + box.width * viewport.zoom;
      const bottom = top + box.height * viewport.zoom;
      const margin = 48;
      const outside = left < margin || top < margin || right > rect.width - margin || bottom > rect.height - 160;
      if (!outside) return;
      void flow.setCenter(box.x + box.width / 2, box.y + box.height / 2, {
        zoom: viewport.zoom,
        duration: reduced ? 0 : tokens.motion.durationLayout,
      });
    },
    [flow, layout, reduced, tokens],
  );

  const api: CanvasApi = useMemo(
    () => ({
      graph,
      layout,
      focusAgent,
      reveal,
      navigate: (from: AgentId, key: NavigationKey) => {
        const outcome = new TreeNavigator(graph, layout).move(from, key);
        if (outcome.kind === "focus") {
          focusAgent(outcome.agentId);
          reveal(outcome.agentId);
        } else if (outcome.kind === "expand") {
          runtime.view.setBranchMode(outcome.agentId, "expanded");
        } else if (outcome.kind === "collapse") {
          runtime.view.setBranchMode(outcome.agentId, "collapsed");
        }
      },
      openActions: (agentId: AgentId, anchor: DOMRect) => {
        const screen = { x: anchor.left + 24, y: anchor.top + 24 };
        runtime.view.openMenu({ kind: "actions", screen, flow: flow.screenToFlowPosition(screen), agentId });
      },
    }),
    [graph, layout, focusAgent, reveal, runtime, flow],
  );

  const revealRequest = useView((state) => state.revealRequest);
  const handledReveal = useRef(0);
  useEffect(() => {
    if (!revealRequest || handledReveal.current === revealRequest.nonce) return;
    if (!layout.boxes.has(revealRequest.agentId)) return;
    handledReveal.current = revealRequest.nonce;
    const box = layout.boxes.get(revealRequest.agentId);
    if (box && revealRequest.center) {
      const viewport = flow.getViewport();
      const height = containerRef.current?.clientHeight ?? 0;
      const y = revealRequest.top && height > 0 ? box.y + (height / 2 - REVEAL_TOP) / viewport.zoom : box.y + box.height / 2;
      void flow.setCenter(box.x + box.width / 2, y, {
        zoom: viewport.zoom,
        duration: reduced ? 0 : tokens.motion.durationLayout,
      });
    }
    focusAgent(revealRequest.agentId);
  }, [revealRequest, layout, flow, reduced, tokens, focusAgent]);

  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  useEffect(() => {
    if (!selectedAgentId) return;
    const box = layoutRef.current.boxes.get(selectedAgentId);
    const container = containerRef.current;
    if (!box || !container) return;
    const panel = container.parentElement?.querySelector<HTMLElement>(":scope > .ed-panel")?.offsetWidth ?? PANEL_WIDTH;
    const viewport = flow.getViewport();
    const left = box.x * viewport.zoom + viewport.x;
    const right = left + box.width * viewport.zoom;
    const room = container.clientWidth - panel - PANEL_CLEARANCE;
    if (right <= room) return;
    const shift = Math.min(right - room, left - PANEL_CLEARANCE);
    if (shift <= 0) return;
    void flow.setViewport({ x: viewport.x - shift, y: viewport.y, zoom: viewport.zoom }, { duration: reduced ? 0 : tokens.motion.durationComponent });
  }, [selectedAgentId, flow, reduced, tokens]);

  const siblingIndex = useMemo(() => {
    const index = new Map<AgentId, { readonly setSize: number; readonly posInSet: number }>();
    for (const id of layout.boxes.keys()) {
      if (index.has(id)) continue;
      const siblings = graph.siblings(id).filter((sibling) => layout.boxes.has(sibling));
      siblings.forEach((sibling, position) => index.set(sibling, { setSize: siblings.length, posInSet: position + 1 }));
      if (!index.has(id)) index.set(id, { setSize: 1, posInSet: 1 });
    }
    return index;
  }, [graph, layout]);
  const siblingsInfo = useCallback((id: AgentId) => siblingIndex.get(id) ?? { setSize: 1, posInSet: 1 }, [siblingIndex]);

  const focusedAgentId = useView((state) => state.focusedAgentId);
  useEffect(() => {
    if (!focusedAgentId || layout.boxes.has(focusedAgentId)) return;
    let candidate: AgentId | null = agents[focusedAgentId]?.parentId ?? null;
    while (candidate && !layout.boxes.has(candidate)) candidate = agents[candidate]?.parentId ?? null;
    runtime.view.focus(candidate ?? mainAgentId);
  }, [focusedAgentId, layout, agents, mainAgentId, runtime]);


  const nodes: FlowNode[] = useMemo(() => {
    const result: FlowNode[] = [];
    for (const [id, box] of layout.boxes) {
      const position = dragging.get(id) ?? frame.positions.get(id) ?? { x: box.x, y: box.y };
      const children = graph.children(id);
      const data = {
        agentId: id,
        departing: Boolean(departing[id]) && !agents[id],
        hiddenCount: layout.hiddenCounts.get(id) ?? 0,
        depth: box.depth,
        hasChildren: children.length > 0,
        expanded: children.length > 0 && (branchModes[id] ?? "expanded") !== "collapsed",
        isMain: id === mainAgentId,
        entry: entries.get(id) ?? FALLBACK_ENTRY,
        exit: null,
        ...siblingsInfo(id),
      };
      const base = {
        id,
        position,
        data,
        draggable: box.variant !== "compact",
        dragHandle: ".ed-drag-handle",
        selectable: false,
        focusable: false,
        selected: id === selectedAgentId,
        className: frame.animating.has(id) ? "ed-animating" : undefined,
        ...(sizes.has(id) ? { measured: sizes.get(id) } : {}),
      };
      result.push({ ...base, type: box.variant === "main" ? "main" : box.variant === "full" ? "agent" : "compact" } as FlowNode);
    }
    for (const [id, box] of folding) {
      if (layout.boxes.has(id)) continue;
      const parentId = graph.parent(id);
      const parentBox = parentId ? (layout.boxes.get(parentId) ?? folding.get(parentId)) : undefined;
      const data = {
        agentId: id,
        departing: true,
        hiddenCount: 0,
        depth: box.depth,
        hasChildren: false,
        expanded: false,
        isMain: false,
        entry: FALLBACK_ENTRY,
        exit: RopeReach.toward(box, parentBox, 0.5, 72),
        ...siblingsInfo(id),
      };
      result.push({
        id,
        position: frame.positions.get(id) ?? { x: box.x, y: box.y },
        data,
        draggable: false,
        selectable: false,
        focusable: false,
        type: box.variant === "full" ? "agent" : "compact",
        ...(sizes.has(id) ? { measured: sizes.get(id) } : {}),
      } as FlowNode);
    }
    return result;
  }, [layout, frame, dragging, graph, departing, agents, branchModes, mainAgentId, siblingsInfo, selectedAgentId, sizes, folding, entries]);

  const edges: FlowEdge[] = useMemo(() => {
    const routes = pulseRoutes(pulses, layout, graph);
    const result: FlowEdge[] = [];
    for (const [id, box] of layout.boxes) {
      const parentId = graph.parent(id);
      if (!parentId || !layout.has(parentId)) continue;
      result.push({
        id: `tree:${id}`,
        type: "tree",
        source: parentId,
        target: id,
        sourceHandle: "out",
        targetHandle: "in",
        selectable: false,
        focusable: false,
        data: {
          pulses: routes.get(`tree:${id}`) ?? [],
          shape: box.hangs ?? "fan",
          draw: entries.get(id)?.kind === "unfold" ? "in" : undefined,
          drawDelay: entries.get(id)?.kind === "unfold" ? Math.max(0, (entries.get(id)?.delay ?? 0) - DRAW_LEAD) : undefined,
        },
      });
    }
    for (const [id, box] of folding) {
      const parentId = graph.parent(id);
      if (layout.boxes.has(id) || !parentId || !(layout.has(parentId) || folding.has(parentId))) continue;
      result.push({
        id: `tree:${id}`,
        type: "tree",
        source: parentId,
        target: id,
        sourceHandle: "out",
        targetHandle: "in",
        selectable: false,
        focusable: false,
        data: { pulses: [], shape: box.hangs ?? "fan", folding: true, draw: "out" },
      });
    }
    const seen = new Set<string>();
    for (const link of links) {
      const leaving = folding.has(link.from) || folding.has(link.to);
      const from = folding.has(link.from) ? link.from : layout.anchor(link.from);
      const to = folding.has(link.to) ? link.to : layout.anchor(link.to);
      if (!from || !to || from === to) continue;
      const key = `consult:${[from, to].sort().join(":")}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const [source, target] = [from, to].sort() as [AgentId, AgentId];
      result.push({
        id: key,
        type: "consult",
        source,
        target,
        sourceHandle: "link",
        targetHandle: "in",
        zIndex: 1,
        selectable: false,
        focusable: false,
        data: { pulses: routes.get(key) ?? [], leaving, ...consultRoute(layout.boxes.get(source), layout.boxes.get(target), layout.boxes) },
      });
    }
    return result;
  }, [layout, graph, links, pulses, folding, entries]);

  const onNodesChange = useCallback(
    (changes: NodeChangeset<FlowNode>) => {
      const measuredNow = new Map<AgentId, Size>();
      for (const change of changes) {
        if (change.type === "dimensions" && change.dimensions) {
          measuredNow.set(change.id, { width: change.dimensions.width, height: change.dimensions.height });
        }
        if (change.type === "position" && change.position) {
          const position = change.position;
          if (change.dragging) {
            setDragging((current) => new Map(current).set(change.id, position));
          } else {
            runtime.animator.place(change.id, position);
            runtime.view.pin(change.id, pinFor(change.id, position));
            setDragging((current) => {
              const next = new Map(current);
              next.delete(change.id);
              return next;
            });
          }
        }
      }
      if (measuredNow.size > 0) {
        setSizes((current) => {
          let changed = false;
          const next = new Map(current);
          for (const [id, size] of measuredNow) {
            const previous = current.get(id);
            if (previous && Math.abs(previous.width - size.width) < 1 && Math.abs(previous.height - size.height) < 1) continue;
            if (!previous) firstMeasure.current.add(id);
            next.set(id, size);
            changed = true;
          }
          return changed ? next : current;
        });
      }
    },
    [runtime, pinFor],
  );

  const onNodeDragStop = useCallback(
    (_event: unknown, node: FlowNode) => {
      runtime.view.pin(node.id, pinFor(node.id, node.position));
      runtime.animator.place(node.id, node.position);
      setDragging(new Map());
    },
    [runtime, pinFor],
  );

  const onNodeClick = useCallback(
    (event: MouseEvent, node: FlowNode) => {
      if (isInsideControl(event.target)) return;
      const from = runtime.view.state.connectingFrom;
      if (from) {
        void runtime.controller.connect(from, node.id);
        return;
      }
      runtime.view.select(node.id);
    },
    [runtime],
  );

  const onPaneContextMenu = useCallback(
    (event: MouseEvent | globalThis.MouseEvent) => {
      event.preventDefault();
      const screen = { x: event.clientX, y: event.clientY };
      runtime.view.openMenu({ kind: "actions", screen, flow: flow.screenToFlowPosition(screen), agentId: null });
    },
    [runtime, flow],
  );

  const onNodeContextMenu = useCallback(
    (event: MouseEvent, node: FlowNode) => {
      event.preventDefault();
      const screen = { x: event.clientX, y: event.clientY };
      runtime.view.openMenu({ kind: "actions", screen, flow: flow.screenToFlowPosition(screen), agentId: node.id });
    },
    [runtime, flow],
  );

  const onConnect: OnConnect = useCallback(
    (connection) => {
      if (connection.source && connection.target) void runtime.controller.connect(connection.source, connection.target);
    },
    [runtime],
  );

  const onConnectEnd: OnConnectEnd = useCallback(
    (event, state) => {
      if (state.isValid || !state.fromNode) return;
      const point = "changedTouches" in event ? event.changedTouches[0] : event;
      if (!point) return;
      const element = document.elementFromPoint(point.clientX, point.clientY)?.closest<HTMLElement>("[data-agent-id]");
      const target = element?.dataset.agentId;
      if (target && target !== state.fromNode.id) void runtime.controller.connect(state.fromNode.id, target);
    },
    [runtime],
  );

  const fitted = useRef(false);
  useEffect(() => {
    if (fitted.current || layout.boxes.size === 0 || sizes.size < layout.boxes.size) return;
    fitted.current = true;
    requestAnimationFrame(() => void flow.fitView({ padding: "8%", maxZoom: 1 }));
  }, [layout, flow, sizes]);

  const connectingAgent = connectingFrom ? agents[connectingFrom] : undefined;

  return (
    <CanvasContext.Provider value={api}>
      <div className="ed-canvas" ref={containerRef} data-connecting={connectingFrom ? true : undefined}>
        <p id="ed-canvas-help" className="ed-visually-hidden">
          {t("canvas.description")}
        </p>
        <ReactFlow<FlowNode, FlowEdge>
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          elevateNodesOnSelect={false}
          onNodesChange={onNodesChange}
          onNodeDragStop={onNodeDragStop}
          onNodeClick={onNodeClick}
          onNodeContextMenu={onNodeContextMenu}
          onPaneContextMenu={onPaneContextMenu}
          onPaneClick={() => {
            runtime.view.closeMenu();
            runtime.view.stopConnecting();
          }}
          onConnect={onConnect}
          onConnectEnd={onConnectEnd}
          connectionMode={ConnectionMode.Loose}
          nodesFocusable={false}
          edgesFocusable={false}
          disableKeyboardA11y
          deleteKeyCode={null}
          selectionKeyCode={null}
          multiSelectionKeyCode={null}
          elementsSelectable={false}
          zoomOnDoubleClick={false}
          minZoom={0.3}
          maxZoom={1.6}
          proOptions={{ hideAttribution: true }}
          role="tree"
          aria-label={t("canvas.label")}
          aria-describedby="ed-canvas-help"
        >
          <Background gap={24} size={1.2} color="var(--ed-color-canvas-dot)" />
        </ReactFlow>
        <div className="ed-zoom" role="group" aria-label={t("zoom.fit")}>
          <IconButton icon={Minus} label={t("zoom.zoomOut")} tooltipSide="top" onClick={() => void flow.zoomOut({ duration: reduced ? 0 : 200 })} />
          <IconButton icon={Plus} label={t("zoom.zoomIn")} tooltipSide="top" onClick={() => void flow.zoomIn({ duration: reduced ? 0 : 200 })} />
          <IconButton
            icon={Maximize}
            label={t("zoom.fit")}
            tooltipSide="top"
            onClick={() => void flow.fitView({ padding: "8%", maxZoom: 1, duration: reduced ? 0 : tokens.motion.durationLayout })}
          />
        </div>
        {connectingAgent ? (
          <div className="ed-connect-hint" role="status">
            <span>{t("canvas.connectHint", { name: connectingAgent.name })}</span>
            <Button size="sm" tone="ghost" icon={X} onClick={() => runtime.view.stopConnecting()}>
              {t("canvas.cancel")}
            </Button>
          </div>
        ) : null}
        <CanvasMenu />
      </div>
    </CanvasContext.Provider>
  );
}

const FOLD_MS = 320;
const PANEL_WIDTH = 408;
const PANEL_CLEARANCE = 24;
const DRAW_LEAD = 0.1;
const FALLBACK_ENTRY: NodeEntry = { kind: "swap", reach: null, delay: 0 };

function useEntries(
  layout: LayoutResult,
  graph: AgentGraph,
  agents: Readonly<Record<AgentId, unknown>>,
  pulses: readonly Pulse[],
): ReadonlyMap<AgentId, NodeEntry> {
  const previous = useRef<{ readonly boxes: ReadonlyMap<AgentId, NodeBox>; readonly agents: ReadonlySet<AgentId> } | null>(null);
  const plans = useRef<ReadonlyMap<AgentId, NodeEntry>>(new Map());
  if (previous.current?.boxes !== layout.boxes) {
    if (!previous.current) {
      plans.current = EntryPlanner.first(layout.boxes);
    } else {
      const spawning = new Set(pulses.filter((pulse) => pulse.kind === "createAgent").map((pulse) => pulse.to));
      plans.current = EntryPlanner.next(previous.current.boxes, previous.current.agents, layout, graph, spawning);
    }
    previous.current = { boxes: layout.boxes, agents: new Set(Object.keys(agents)) };
  }
  return plans.current;
}

function useFolding(boxes: ReadonlyMap<AgentId, NodeBox>, agents: Readonly<Record<AgentId, unknown>>): ReadonlyMap<AgentId, NodeBox> {
  const previous = useRef(boxes);
  const leaving = useRef<ReadonlyMap<AgentId, { readonly box: NodeBox; readonly until: number }>>(new Map());
  const [, setTick] = useState(0);
  if (previous.current !== boxes) {
    const next = new Map(leaving.current);
    for (const [id, box] of previous.current) if (!boxes.has(id) && agents[id] && box.variant !== "main") next.set(id, { box, until: performance.now() + FOLD_MS });
    for (const id of boxes.keys()) next.delete(id);
    previous.current = boxes;
    leaving.current = next;
  }
  const current = leaving.current;
  useEffect(() => {
    if (current.size === 0) return;
    const soonest = Math.min(...[...current.values()].map((entry) => entry.until));
    const timer = setTimeout(() => {
      const now = performance.now();
      leaving.current = new Map([...leaving.current].filter(([, entry]) => entry.until > now));
      setTick((value) => value + 1);
    }, Math.max(0, soonest - performance.now()) + 16);
    return () => clearTimeout(timer);
  }, [current]);
  return useMemo(() => new Map([...current].map(([id, entry]) => [id, entry.box])), [current]);
}
