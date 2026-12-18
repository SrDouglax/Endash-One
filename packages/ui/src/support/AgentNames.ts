const AGENT_ID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g;

export function withAgentNames(text: string, agents: Readonly<Record<string, { readonly name: string } | undefined>>): string {
  return text.replace(AGENT_ID, (id) => agents[id]?.name ?? id);
}
