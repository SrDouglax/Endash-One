import type { AgentId } from "../data/types";
import type { AgentGraph } from "../state/AgentGraph";
import type { BranchMode, Point } from "../state/ViewStore";

export type NodeVariant = "main" | "full" | "compact";

export type Arrangement = "fan" | "below" | "right";

export interface Size {
  readonly width: number;
  readonly height: number;
}

export interface NodeBox {
  readonly id: AgentId;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly variant: NodeVariant;
  readonly depth: number;
  readonly hangs: Arrangement | null;
}

export interface LayoutMetrics {
  readonly fanGap: number;
  readonly fanDrop: number;
  readonly stackGap: number;
  readonly indent: number;
  readonly columnGap: number;
  readonly rootGap: number;
  readonly estimates: Readonly<Record<NodeVariant, Size>>;
}

export const defaultLayoutMetrics: LayoutMetrics = {
  fanGap: 80,
  fanDrop: 120,
  stackGap: 32,
  indent: 40,
  columnGap: 64,
  rootGap: 160,
  estimates: {
    main: { width: 560, height: 196 },
    full: { width: 272, height: 124 },
    compact: { width: 200, height: 40 },
  },
};

interface Block {
  readonly id: AgentId;
  readonly size: Size;
  readonly variant: NodeVariant;
  readonly depth: number;
  readonly width: number;
  readonly height: number;
  readonly nodeDx: number;
  readonly children: readonly { readonly block: Block; readonly dx: number; readonly dy: number }[];
  readonly arrangement: Arrangement | null;
}

export class LayoutResult {
  constructor(
    readonly boxes: ReadonlyMap<AgentId, NodeBox>,
    readonly hiddenCounts: ReadonlyMap<AgentId, number>,
    private readonly graph: AgentGraph,
  ) {}

  has(id: AgentId): boolean {
    return this.boxes.has(id);
  }

  anchor(id: AgentId): AgentId | null {
    if (this.boxes.has(id)) return id;
    for (const ancestor of this.graph.ancestors(id)) {
      if (this.boxes.has(ancestor)) return ancestor;
    }
    return null;
  }
}

export class TreeLayout {
  constructor(private readonly metrics: LayoutMetrics = defaultLayoutMetrics) {}

  arrangementFor(depth: number): Arrangement {
    if (depth === 0) return "fan";
    if (depth === 1) return "below";
    return "right";
  }

  compute(
    graph: AgentGraph,
    modes: Readonly<Record<AgentId, BranchMode>>,
    pinned: Readonly<Record<AgentId, Point>>,
    sizes: ReadonlyMap<AgentId, Size>,
  ): LayoutResult {
    const boxes = new Map<AgentId, NodeBox>();
    const hidden = new Map<AgentId, number>();
    const modeOf = (id: AgentId): BranchMode => modes[id] ?? "expanded";

    const measure = (id: AgentId, depth: number, compact: boolean): Block => {
      const variant: NodeVariant = id === graph.mainAgentId ? "main" : compact ? "compact" : "full";
      const size = sizes.get(id) ?? this.metrics.estimates[variant];
      const mode = modeOf(id);
      const kids = graph.children(id).filter((child) => !pinned[child]);
      if (mode === "collapsed" || kids.length === 0) {
        if (mode === "collapsed") {
          const count = graph.descendants(id).length;
          if (count > 0) hidden.set(id, count);
        }
        return { id, size, variant, depth, width: size.width, height: size.height, nodeDx: 0, children: [], arrangement: null };
      }
      const childCompact = compact || mode === "minimized";
      const arrangement = this.arrangementFor(depth);
      const blocks = kids.map((kid) => measure(kid, depth + 1, childCompact));
      if (arrangement === "fan") {
        const row = blocks.reduce((sum, block) => sum + block.width, 0) + this.metrics.fanGap * (blocks.length - 1);
        const width = Math.max(size.width, row);
        let cursor = (width - row) / 2;
        const children = blocks.map((block) => {
          const placed = { block, dx: cursor, dy: size.height + this.metrics.fanDrop };
          cursor += block.width + this.metrics.fanGap;
          return placed;
        });
        const tallest = Math.max(...blocks.map((block) => block.height));
        return {
          id,
          size,
          variant,
          depth,
          width,
          height: size.height + this.metrics.fanDrop + tallest,
          nodeDx: (width - size.width) / 2,
          children,
          arrangement,
        };
      }
      if (arrangement === "below") {
        let cursor = size.height + this.metrics.stackGap;
        const children = blocks.map((block) => {
          const placed = { block, dx: this.metrics.indent, dy: cursor };
          cursor += block.height + this.metrics.stackGap;
          return placed;
        });
        const widest = Math.max(...blocks.map((block) => block.width));
        return {
          id,
          size,
          variant,
          depth,
          width: Math.max(size.width, this.metrics.indent + widest),
          height: cursor - this.metrics.stackGap,
          nodeDx: 0,
          children,
          arrangement,
        };
      }
      const column = size.width + this.metrics.columnGap;
      let cursor = 0;
      const children = blocks.map((block) => {
        const placed = { block, dx: column, dy: cursor };
        cursor += block.height + this.metrics.stackGap;
        return placed;
      });
      const widest = Math.max(...blocks.map((block) => block.width));
      return {
        id,
        size,
        variant,
        depth,
        width: column + widest,
        height: Math.max(size.height, cursor - this.metrics.stackGap),
        nodeDx: 0,
        children,
        arrangement,
      };
    };

    const place = (block: Block, left: number, top: number, hangs: Arrangement | null) => {
      boxes.set(block.id, {
        id: block.id,
        x: left + block.nodeDx,
        y: top,
        width: block.size.width,
        height: block.size.height,
        variant: block.variant,
        depth: block.depth,
        hangs,
      });
      for (const child of block.children) place(child.block, left + child.dx, top + child.dy, block.arrangement);
    };

    let rootRight: number | null = null;
    for (const root of graph.roots()) {
      const block = measure(root, 0, false);
      const pin = pinned[root];
      if (pin) {
        place(block, pin.x - block.nodeDx, root === graph.mainAgentId ? pin.y - block.size.height : pin.y, null);
        continue;
      }
      const left: number = rootRight === null ? -block.nodeDx : rootRight + this.metrics.rootGap;
      place(block, left, -block.size.height, null);
      rootRight = left + block.width;
    }

    for (const id of graph.depthFirst()) {
      const pin = pinned[id];
      if (!pin || boxes.has(id)) continue;
      const ancestors = graph.ancestors(id);
      if (ancestors.some((ancestor) => modeOf(ancestor) === "collapsed")) continue;
      const compact = ancestors.some((ancestor) => modeOf(ancestor) === "minimized");
      const depth = graph.depth(id);
      const block = measure(id, depth, compact);
      place(block, pin.x - block.nodeDx, pin.y, null);
    }

    return new LayoutResult(boxes, hidden, graph);
  }
}
