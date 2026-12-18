import type { Agent, AgentId, AgentState } from "../data/types";

export interface AgentGraphSource {
  readonly agents: Readonly<Record<AgentId, Agent>>;
  readonly agentOrder: readonly AgentId[];
  readonly mainAgentId: AgentId | null;
}

const ACTIVE_STATES: ReadonlySet<AgentState> = new Set<AgentState>([
  "thinking",
  "usingTool",
  "waitingForYou",
  "delegating",
  "finishing",
]);

export class AgentGraph {
  private static readonly cache = new WeakMap<AgentGraphSource, AgentGraph>();

  static of(source: AgentGraphSource): AgentGraph {
    const cached = AgentGraph.cache.get(source);
    if (cached) return cached;
    const graph = new AgentGraph(source);
    AgentGraph.cache.set(source, graph);
    return graph;
  }

  static isActive(state: AgentState): boolean {
    return ACTIVE_STATES.has(state);
  }

  static isBusy(agent: Agent): boolean {
    return ACTIVE_STATES.has(agent.state) || agent.turnOpen === true;
  }

  private readonly childrenById = new Map<AgentId | null, AgentId[]>();

  private constructor(private readonly source: AgentGraphSource) {
    for (const id of source.agentOrder) {
      const agent = source.agents[id];
      if (!agent) continue;
      const parentKey = agent.parentId && source.agents[agent.parentId] ? agent.parentId : null;
      const list = this.childrenById.get(parentKey) ?? [];
      list.push(id);
      this.childrenById.set(parentKey, list);
    }
  }

  get mainAgentId(): AgentId | null {
    return this.source.mainAgentId;
  }

  agent(id: AgentId): Agent | undefined {
    return this.source.agents[id];
  }

  roots(): readonly AgentId[] {
    return this.childrenById.get(null) ?? [];
  }

  children(id: AgentId): readonly AgentId[] {
    return this.childrenById.get(id) ?? [];
  }

  parent(id: AgentId): AgentId | null {
    const parentId = this.source.agents[id]?.parentId ?? null;
    return parentId && this.source.agents[parentId] ? parentId : null;
  }

  siblings(id: AgentId): readonly AgentId[] {
    const parentId = this.parent(id);
    return parentId ? this.children(parentId) : this.roots();
  }

  depth(id: AgentId): number {
    let depth = 0;
    let current = this.parent(id);
    while (current) {
      depth += 1;
      current = this.parent(current);
    }
    return depth;
  }

  ancestors(id: AgentId): AgentId[] {
    const result: AgentId[] = [];
    let current = this.parent(id);
    while (current) {
      result.push(current);
      current = this.parent(current);
    }
    return result;
  }

  descendants(id: AgentId): AgentId[] {
    const result: AgentId[] = [];
    const stack = [...this.children(id)].reverse();
    while (stack.length > 0) {
      const next = stack.pop();
      if (!next) break;
      result.push(next);
      stack.push(...[...this.children(next)].reverse());
    }
    return result;
  }

  depthFirst(): AgentId[] {
    const result: AgentId[] = [];
    for (const root of this.roots()) {
      result.push(root, ...this.descendants(root));
    }
    return result;
  }

  activeAgents(): Agent[] {
    return this.source.agentOrder
      .map((id) => this.source.agents[id])
      .filter((agent): agent is Agent => Boolean(agent && AgentGraph.isBusy(agent)));
  }
}

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
