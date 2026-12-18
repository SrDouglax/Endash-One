import type { AgentId, BudgetPresetId } from "../types";

export interface AgentProfile {
  readonly name: string;
  readonly preset: BudgetPresetId;
}

export interface ProfileStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

class MemoryStorage implements ProfileStorage {
  private readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

function defaultStorage(): ProfileStorage {
  try {
    if (typeof localStorage !== "undefined") return localStorage;
  } catch {
    return new MemoryStorage();
  }
  return new MemoryStorage();
}

export class NameBook {
  private profiles: Record<AgentId, AgentProfile>;
  private readonly waiting = new Map<AgentId, AgentProfile[]>();

  constructor(
    private readonly storage: ProfileStorage = defaultStorage(),
    private readonly key = "endash.agentProfiles",
  ) {
    this.profiles = this.read();
  }

  get(agentId: AgentId): AgentProfile | undefined {
    return this.profiles[agentId];
  }

  expect(parentId: AgentId, profile: AgentProfile): void {
    const list = this.waiting.get(parentId) ?? [];
    list.push(profile);
    this.waiting.set(parentId, list);
  }

  cancel(parentId: AgentId, profile: AgentProfile): void {
    const list = this.waiting.get(parentId);
    if (!list) return;
    const index = list.indexOf(profile);
    if (index >= 0) list.splice(index, 1);
  }

  claim(parentId: AgentId, agentId: AgentId): AgentProfile | undefined {
    const profile = this.waiting.get(parentId)?.shift();
    if (profile) this.set(agentId, profile);
    return profile;
  }

  set(agentId: AgentId, profile: AgentProfile): void {
    this.profiles = { ...this.profiles, [agentId]: profile };
    this.write();
  }

  forget(agentId: AgentId): void {
    if (!this.profiles[agentId]) return;
    const { [agentId]: _removed, ...rest } = this.profiles;
    this.profiles = rest;
    this.write();
  }

  private read(): Record<AgentId, AgentProfile> {
    try {
      const raw = this.storage.getItem(this.key);
      if (!raw) return {};
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return {};
      const result: Record<AgentId, AgentProfile> = {};
      for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
        if (!value || typeof value !== "object") continue;
        const { name, preset } = value as { name?: unknown; preset?: unknown };
        if (typeof name !== "string") continue;
        result[id] = { name, preset: preset === "small" || preset === "large" ? preset : "medium" };
      }
      return result;
    } catch {
      return {};
    }
  }

  private write(): void {
    try {
      this.storage.setItem(this.key, JSON.stringify(this.profiles));
    } catch {
      return;
    }
  }
}

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
