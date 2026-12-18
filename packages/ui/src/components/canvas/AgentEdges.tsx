import { useInternalNode, type Edge, type EdgeProps, type InternalNode } from "@xyflow/react";
import { memo, useRef } from "react";
import { ActionPulse, type PulseView } from "./ActionPulse";

export type TreeEdgeShape = "fan" | "below" | "right";

export interface AgentEdgeData extends Record<string, unknown> {
  readonly pulses: readonly PulseView[];
  readonly shape?: TreeEdgeShape;
}

export type TreeFlowEdge = Edge<AgentEdgeData, "tree">;
export type ConsultFlowEdge = Edge<AgentEdgeData, "consult">;

const HEADER_Y = 22;
const RADIUS = 8;

function fanPath(parent: Box, child: Box): string {
  const sx = parent.x + parent.width / 2;
  const sy = parent.y + parent.height;
  const tx = child.x + child.width / 2;
  const ty = child.y;
  const bend = Math.max(24, (ty - sy) * 0.6);
  return `M ${sx} ${sy} C ${sx} ${sy + bend}, ${tx} ${ty - bend}, ${tx} ${ty}`;
}

function belowPath(parent: Box, child: Box): string {
  const rail = parent.x + 16;
  const sy = parent.y + parent.height;
  const cy = child.y + Math.min(HEADER_Y, child.height / 2);
  const r = Math.min(RADIUS, Math.max(0, child.x - rail), Math.max(0, cy - sy));
  return `M ${rail} ${sy} L ${rail} ${cy - r} Q ${rail} ${cy} ${rail + r} ${cy} L ${child.x} ${cy}`;
}

function rightPath(parent: Box, child: Box): string {
  const sx = parent.x + parent.width;
  const sy = parent.y + Math.min(HEADER_Y, parent.height / 2);
  const cy = child.y + Math.min(HEADER_Y, child.height / 2);
  if (Math.abs(cy - sy) < 1) return `M ${sx} ${sy} L ${child.x} ${cy}`;
  const rail = sx + Math.max(8, (child.x - sx) / 2);
  const r = Math.min(RADIUS, (cy - sy) / 2, rail - sx, child.x - rail);
  return `M ${sx} ${sy} L ${rail - r} ${sy} Q ${rail} ${sy} ${rail} ${sy + r} L ${rail} ${cy - r} Q ${rail} ${cy} ${rail + r} ${cy} L ${child.x} ${cy}`;
}

function TreeEdgeView({ source, target, data }: EdgeProps<TreeFlowEdge>) {
  const pathRef = useRef<SVGPathElement>(null);
  const parent = boxOf(useInternalNode(source));
  const child = boxOf(useInternalNode(target));
  if (!parent || !child) return null;
  const shape = data?.shape ?? "fan";
  const path = shape === "below" ? belowPath(parent, child) : shape === "right" ? rightPath(parent, child) : fanPath(parent, child);
  return (
    <g className="ed-edge ed-edge--tree" data-shape={shape}>
      <path ref={pathRef} d={path} className="ed-edge__line" />
      {data?.pulses.map((pulse) => <ActionPulse key={pulse.id} pulse={pulse} path={path} pathRef={pathRef} />)}
    </g>
  );
}

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

function boxOf(node: InternalNode | undefined): Box | null {
  if (!node) return null;
  const width = node.measured.width ?? node.width ?? 0;
  const height = node.measured.height ?? node.height ?? 0;
  return { x: node.internals.positionAbsolute.x, y: node.internals.positionAbsolute.y, width, height };
}

function sidePoints(a: Box, b: Box) {
  const aCenter = { x: a.x + a.width / 2, y: a.y + a.height / 2 };
  const bCenter = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  const horizontal = Math.abs(bCenter.x - aCenter.x) > Math.abs(bCenter.y - aCenter.y) * 1.2;
  if (horizontal) {
    const direction = bCenter.x > aCenter.x ? 1 : -1;
    return {
      start: { x: direction > 0 ? a.x + a.width : a.x, y: aCenter.y },
      end: { x: direction > 0 ? b.x : b.x + b.width, y: bCenter.y },
      horizontal,
      direction,
    };
  }
  const direction = bCenter.y > aCenter.y ? 1 : -1;
  return {
    start: { x: aCenter.x + a.width * 0.25, y: direction > 0 ? a.y + a.height : a.y },
    end: { x: bCenter.x + b.width * 0.25, y: direction > 0 ? b.y : b.y + b.height },
    horizontal,
    direction,
  };
}

function ConsultEdgeView({ source, target, data }: EdgeProps<ConsultFlowEdge>) {
  const pathRef = useRef<SVGPathElement>(null);
  const a = boxOf(useInternalNode(source));
  const b = boxOf(useInternalNode(target));
  if (!a || !b) return null;
  const { start, end, horizontal, direction } = sidePoints(a, b);
  const reach = horizontal ? Math.max(40, Math.abs(end.x - start.x) / 2) : Math.max(40, Math.abs(end.y - start.y) / 2);
  const path = horizontal
    ? `M ${start.x} ${start.y} C ${start.x + reach * direction} ${start.y - 36}, ${end.x - reach * direction} ${end.y - 36}, ${end.x} ${end.y}`
    : `M ${start.x} ${start.y} C ${start.x + 48} ${start.y + reach * direction}, ${end.x + 48} ${end.y - reach * direction}, ${end.x} ${end.y}`;
  return (
    <g className="ed-edge ed-edge--consult">
      <path ref={pathRef} d={path} className="ed-edge__line" />
      <circle cx={start.x} cy={start.y} r={2.5} className="ed-edge__end" />
      <circle cx={end.x} cy={end.y} r={2.5} className="ed-edge__end" />
      {data?.pulses.map((pulse) => <ActionPulse key={pulse.id} pulse={pulse} path={path} pathRef={pathRef} />)}
    </g>
  );
}

export const TreeEdge = memo(TreeEdgeView);
export const ConsultEdge = memo(ConsultEdgeView);
