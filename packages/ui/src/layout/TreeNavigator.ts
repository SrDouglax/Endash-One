import type { AgentId } from "../data/types";
import type { AgentGraph } from "../state/AgentGraph";
import type { LayoutResult } from "./TreeLayout";

export type NavigationKey = "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight" | "Home" | "End";

export type NavigationOutcome =
  | { readonly kind: "focus"; readonly agentId: AgentId }
  | { readonly kind: "expand"; readonly agentId: AgentId }
  | { readonly kind: "collapse"; readonly agentId: AgentId }
  | { readonly kind: "none" };

export class TreeNavigator {
  constructor(
    private readonly graph: AgentGraph,
    private readonly layout: LayoutResult,
  ) {}

  static isNavigationKey(key: string): key is NavigationKey {
    return ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"].includes(key);
  }

  visibleOrder(): AgentId[] {
    return this.graph.depthFirst().filter((id) => this.layout.boxes.has(id));
  }

  move(from: AgentId, key: NavigationKey): NavigationOutcome {
    const order = this.visibleOrder();
    const index = order.indexOf(from);
    if (index < 0) return order[0] ? { kind: "focus", agentId: order[0] } : { kind: "none" };
    switch (key) {
      case "ArrowDown":
        return this.focus(order[index + 1]);
      case "ArrowUp":
        return this.focus(order[index - 1]);
      case "Home":
        return this.focus(order[0]);
      case "End":
        return this.focus(order[order.length - 1]);
      case "ArrowRight": {
        const children = this.graph.children(from);
        if (children.length === 0) return { kind: "none" };
        const first = children.find((child) => this.layout.boxes.has(child));
        return first ? { kind: "focus", agentId: first } : { kind: "expand", agentId: from };
      }
      case "ArrowLeft": {
        const children = this.graph.children(from);
        const expanded = children.some((child) => this.layout.boxes.has(child));
        if (children.length > 0 && expanded && this.layout.has(from)) return { kind: "collapse", agentId: from };
        return this.focus(this.graph.parent(from) ?? undefined);
      }
    }
  }

  private focus(agentId: AgentId | undefined): NavigationOutcome {
    return agentId ? { kind: "focus", agentId } : { kind: "none" };
  }
}
