import { createContext, useContext } from "react";
import type { AgentId } from "../../data/types";
import type { LayoutResult } from "../../layout/TreeLayout";
import type { NavigationKey } from "../../layout/TreeNavigator";
import type { AgentGraph } from "../../state/AgentGraph";

export interface CanvasApi {
  readonly graph: AgentGraph;
  readonly layout: LayoutResult;
  navigate(from: AgentId, key: NavigationKey): void;
  focusAgent(agentId: AgentId): void;
  reveal(agentId: AgentId): void;
  openActions(agentId: AgentId, anchor: DOMRect): void;
}

export const CanvasContext = createContext<CanvasApi | null>(null);

export function useCanvasApi(): CanvasApi {
  const api = useContext(CanvasContext);
  if (!api) throw new Error("useCanvasApi must be used inside AgentCanvas");
  return api;
}
