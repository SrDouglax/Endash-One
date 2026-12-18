import { WorkspaceCommandError, type Unsubscribe } from "../AgentWorkspaceSource";
import type {
  ChangeItem,
  Checkpoint,
  EmbeddingSettings,
  FeatureItem,
  FeedbackBundle,
  ImportItem,
  ImportProgress,
  ImportProgressListener,
  ImportReport,
  ImportRequest,
  ImportSource,
  McpCandidate,
  McpImportSource,
  McpServer,
  McpTransport,
  MemoryEntry,
  MemoryRevision,
  PluginItem,
  Policy,
  ServicesListener,
  ServicesSource,
  ServicesTopic,
  SkillItem,
  TelemetryStatus,
  UsageSettings,
  UsageStatusView,
  ThemeItem,
  ThemeList,
  Worktree,
} from "../ServicesSource";
import type { AgentId, PermissionMode } from "../types";
import { MockClock } from "./MockClock";
import { MOCK_PRESETS, MOCK_USAGE } from "./mockCatalog";

const HOUR = 3_600_000;

const MOCK_MCP: Readonly<Record<McpImportSource, readonly { readonly name: string; readonly transport: McpTransport }[]>> = {
  claude: [
    { name: "github", transport: { kind: "stdio", command: "npx", args: ["-y", "@modelcontextprotocol/server-github"] } },
    { name: "linear", transport: { kind: "http", url: "https://mcp.linear.app/mcp" } },
  ],
  codex: [{ name: "playwright", transport: { kind: "stdio", command: "npx", args: ["@playwright/mcp@latest"] } }],
};

const MOCK_IMPORTS: Readonly<Record<ImportSource, Readonly<Record<string, number>>>> = {
  claude: { instructions: 1, memory: 14, skill: 3 },
  codex: { instructions: 1, configuration: 1, memory: 4, session: 22 },
  t3: { session: 40, events: 64 },
};

const MOCK_PAGE = 24;

const MOCK_TITLES: Readonly<Record<string, readonly (readonly string[])[]>> = {
  memory: [["Preferências de código", "Convenções do repositório", "Como rodar os testes", "Decisões de arquitetura", "Glossário do produto", "Contatos do time", "Padrões de commit", "Ambientes de deploy", "Regras de revisão", "Dicas de depuração", "Estilo dos textos", "Limites de custo", "Fluxo de release", "Atalhos do editor"]],
  skill: [["revisar-pr", "gerar-changelog", "migrar-banco"]],
  configuration: [["config.toml"]],
  session: [
    ["Corrigir", "Refatorar", "Revisar", "Testar", "Documentar", "Otimizar", "Migrar", "Investigar"],
    ["o login", "o checkout", "a busca", "o carrinho", "a API de pedidos", "o painel admin", "os e-mails", "o upload de fotos"],
  ],
  events: [
    ["Deploy", "Build", "Revisão", "Testes", "Migração", "Alerta de uso", "Rollback", "Pedido de aprovação"],
    ["da API", "do app", "do checkout", "do banco", "do painel", "da landing", "dos pagamentos", "da busca"],
  ],
};

function mockTitle(kind: string, index: number): string {
  const [first, second] = MOCK_TITLES[kind] ?? [];
  if (!first) return `${kind} ${index + 1}`;
  const head = first[index % first.length] ?? kind;
  if (!second) return head;
  const tail = second[(index * 3 + Math.floor(index / first.length)) % second.length] ?? "";
  return `${head} ${tail}`;
}

export interface MockServicesOptions {
  readonly clock?: MockClock;
  readonly onAgentMode?: (agentId: AgentId, mode: PermissionMode) => void;
  readonly onAgentModel?: (agentId: AgentId, modelId: string) => void;
}

export class MockServicesSource implements ServicesSource {
  private readonly clock: MockClock;
  private readonly listeners = new Set<ServicesListener>();
  private readonly importListeners = new Set<ImportProgressListener>();
  private readonly cancelled = new Set<string>();
  private operations = 0;
  private readonly start = Date.now();
  private memories: MemoryEntry[];
  private readonly forgotten = new Map<string, MemoryEntry>();
  private worktrees: Worktree[];
  private checkpoints: Checkpoint[];
  private servers: McpServer[] = [{ agentId: "main", name: "docs", tools: ["search", "fetch"] }];
  private plugins: PluginItem[] = [
    { id: "endash.providers", name: "Providers", version: "1.0.0", builtin: true, enabled: true, status: "running", reason: null },
    { id: "endash.themes", name: "Themes", version: "1.0.0", builtin: true, enabled: true, status: "running", reason: null },
    { id: "studio.notes", name: "Notes bridge", version: "0.4.2", builtin: false, enabled: false, status: "disabled", reason: null },
  ];
  private themes: ThemeList;
  private skills: SkillItem[] = [
    { id: "endash.skills.review", name: "Code review", description: "Reviews a change for bugs and missing tests.", source: "endash", enabled: true, removable: true },
    { id: "claude.skills.release", name: "Release notes", description: "Drafts release notes from merged work.", source: "claude", enabled: false, removable: true },
  ];
  private features: FeatureItem[] = [
    { id: "endash.providers.openai", enabled: true },
    { id: "endash.providers.codex", enabled: true },
    { id: "endash.tools.remember", enabled: true },
    { id: "endash.tools.shell", enabled: true },
    { id: "endash.tools.suggest", enabled: false },
  ];
  private changes: ChangeItem[];
  private policy: Policy = {
    sensitive: ["~/.ssh", "~/.aws"],
    rules: [{ agentId: null, kind: "domain", value: "github.com", action: "network", decision: "allow" }],
  };
  private usage: UsageStatusView = {
    settings: { usdDay: null, usdMonth: null, plans: [], presets: MOCK_PRESETS },
    providers: MOCK_USAGE.providers,
    meters: [],
    paused: false,
  };
  private telemetryState: TelemetryStatus = { enabled: true, endpoint: null, counts: { sessions: 12, crashes: 0 } };

  constructor(private readonly options: MockServicesOptions = {}) {
    this.clock = options.clock ?? new MockClock();
    const now = this.start;
    this.memories = [
      this.memory("m1", "Release checklist", "Run the full build, tag the version and update the changelog.", now - 2 * HOUR, 0.8),
      this.memory("m2", "Preferred test runner", "The team uses the built in node test runner for new packages.", now - 26 * HOUR, 0.5),
      this.memory("m3", "API rate limits", "The billing API allows 50 requests per second per key.", now - 72 * HOUR, 0.6),
    ];
    this.worktrees = [
      { id: "w1", agentId: "main", branch: "endash/task-refactor", base: "a1b2c3d", root: "~/projects/shop", folder: "~/.endash/worktrees/w1", state: "pending" },
      { id: "w2", agentId: "main", branch: "endash/task-docs", base: "a1b2c3d", root: "~/projects/shop", folder: "~/.endash/worktrees/w2", state: "merged" },
    ];
    this.checkpoints = [
      { id: "c1", agentId: "main", path: "src/cart.ts", existed: true, at: now - 20 * 60_000 },
      { id: "c2", agentId: "main", path: "src/cart.test.ts", existed: false, at: now - 18 * 60_000 },
    ];
    const builtin: ThemeItem[] = [
      { id: "endash.themes.light", name: "Light", mode: "light", colors: { background: "#ffffff", foreground: "#111111" }, fonts: {}, spacing: {}, radii: {}, durations: {}, easings: {} },
      { id: "endash.themes.dark", name: "Dark", mode: "dark", colors: { background: "#111111", foreground: "#f5f5f5" }, fonts: {}, spacing: {}, radii: {}, durations: {}, easings: {} },
      {
        id: "studio.themes.paper",
        name: "Paper",
        mode: "light",
        colors: { background: "#f6f1e7", foreground: "#2b2620", surface: "#fffaf0", muted: "#7a6f60", focus: "#b4561f" },
        fonts: {},
        radii: { md: 10 },
        durations: {},
        spacing: {},
        easings: {},
      },
    ];
    this.themes = { selected: null, themes: builtin };
    this.changes = [
      { revision: "4f1c2a9e0b7d6c5a4f1c2a9e0b7d6c5a4f1c2a9e", description: "Connect docs server", at: now - 3 * HOUR },
      { revision: "9e8d7c6b5a4f3e2d1c0b9e8d7c6b5a4f3e2d1c0b", description: "Enable memory", at: now - 30 * HOUR },
    ];
  }

  searchMemory(query: string): Promise<readonly MemoryEntry[]> {
    const needle = query.trim().toLowerCase();
    return this.later(() =>
      this.memories
        .filter((entry) => !needle || `${entry.title} ${entry.content}`.toLowerCase().includes(needle))
        .map((entry) => ({ ...entry, score: needle ? 0.82 : null })),
    );
  }

  recallMemory(id: string): Promise<MemoryEntry | null> {
    return this.later(() => this.memories.find((entry) => entry.id === id) ?? null);
  }

  forgetMemory(id: string): Promise<void> {
    return this.later(() => {
      const entry = this.memories.find((candidate) => candidate.id === id);
      if (!entry) throw new WorkspaceCommandError({ key: "backend.memory.unknown" });
      this.memories = this.memories.filter((candidate) => candidate.id !== id);
      this.forgotten.set(id, entry);
      this.changed("memory");
    });
  }

  undoMemory(id: string): Promise<MemoryEntry | null> {
    return this.later(() => {
      const entry = this.forgotten.get(id);
      if (!entry) throw new WorkspaceCommandError({ key: "backend.memory.noRevision" });
      this.forgotten.delete(id);
      this.memories = [entry, ...this.memories];
      this.changed("memory");
      return entry;
    });
  }

  memoryHistory(id: string): Promise<readonly MemoryRevision[]> {
    return this.later(() => [{ revision: `${id}-r1`, at: this.start - HOUR }]);
  }

  memorySettings(): Promise<EmbeddingSettings | null> {
    return this.later(() => ({ provider: "OpenAI", model: "text-embedding-3-small", endpoint: null }));
  }

  generateInstructions(_agentId: AgentId, memoryIds: readonly string[]): Promise<readonly string[]> {
    return this.later(() => {
      if (memoryIds.some((id) => !this.memories.some((entry) => entry.id === id))) {
        throw new WorkspaceCommandError({ key: "backend.memory.unknown" });
      }
      return ["CLAUDE.md", "AGENTS.md"];
    }, 500);
  }

  listWorktrees(): Promise<readonly Worktree[]> {
    return this.later(() => this.worktrees);
  }

  mergeWorktree(id: string): Promise<boolean> {
    return this.later(() => {
      this.worktrees = this.worktrees.map((entry) => (entry.id === id ? { ...entry, state: "merged" } : entry));
      this.changed("worktrees");
      return true;
    }, 600);
  }

  listCheckpoints(agentId: AgentId): Promise<readonly Checkpoint[]> {
    return this.later(() => this.checkpoints.filter((entry) => entry.agentId === agentId));
  }

  undoCheckpoint(id: string, agentId: AgentId): Promise<void> {
    return this.later(() => {
      if (!this.checkpoints.some((entry) => entry.id === id && entry.agentId === agentId)) {
        throw new WorkspaceCommandError({ key: "backend.checkpoint.unknown" });
      }
      this.checkpoints = this.checkpoints.filter((entry) => entry.id !== id);
      this.changed("checkpoints");
    });
  }

  listMcp(): Promise<readonly McpServer[]> {
    return this.later(() => this.servers);
  }

  connectMcp(agentId: AgentId, name: string, transport: McpTransport): Promise<McpServer> {
    return this.later(() => {
      const server = { agentId, name, tools: transport.kind === "http" ? ["query"] : ["run"] };
      this.servers = [...this.servers.filter((entry) => !(entry.agentId === agentId && entry.name === name)), server];
      this.changed("mcp");
      return server;
    }, 500);
  }

  disconnectMcp(agentId: AgentId, name: string): Promise<void> {
    return this.later(() => {
      this.servers = this.servers.filter((entry) => !(entry.agentId === agentId && entry.name === name));
      this.changed("mcp");
    });
  }

  importMcp(source: McpImportSource, agentId: AgentId): Promise<readonly McpCandidate[]> {
    return this.later(() => MOCK_MCP[source].map((entry) => ({ agentId, ...entry })), 500);
  }

  previewImport(source: ImportSource, _agentId: AgentId | null, offset = 0): Promise<ImportReport> {
    return this.later(() => {
      const all = MockServicesSource.items(source);
      const end = offset + MOCK_PAGE;
      return {
        source,
        counts: MOCK_IMPORTS[source],
        imported: 0,
        skipped: 0,
        items: all.slice(offset, end),
        totalItems: all.length,
        nextOffset: end < all.length ? end : null,
      };
    }, offset ? 400 : 500);
  }

  runImport(source: ImportSource, _agentId: AgentId | null, request: ImportRequest = {}): Promise<ImportReport> {
    const operation = `import-${++this.operations}`;
    const picked = MockServicesSource.items(source).filter(
      (item) => (!request.itemIds && !request.kinds) || request.itemIds?.includes(item.id) || request.kinds?.includes(item.kind),
    );
    const steps = 8;
    const emit = (phase: ImportProgress["phase"], step: number) => {
      const processed = Math.round((picked.length * step) / steps);
      for (const listener of this.importListeners) listener({ operation, source, action: "run", phase, processed, imported: processed, skipped: 0 });
    };
    return new Promise((resolve) => {
      emit("started", 0);
      const tick = (step: number) => {
        if (this.cancelled.has(operation)) {
          emit("cancelled", step);
          const imported = Math.round((picked.length * step) / steps);
          resolve({ source, counts: {}, imported, skipped: 0, items: [], totalItems: 0, nextOffset: null });
          return;
        }
        if (step >= steps) {
          emit("completed", steps);
          const counts: Record<string, number> = {};
          for (const item of picked) counts[item.kind] = (counts[item.kind] ?? 0) + 1;
          resolve({ source, counts, imported: picked.length, skipped: 0, items: [], totalItems: 0, nextOffset: null });
          return;
        }
        emit("running", step);
        this.clock.after(350, () => tick(step + 1));
      };
      this.clock.after(200, () => tick(1));
    });
  }

  cancelImport(operation: string): Promise<void> {
    return this.later(() => {
      this.cancelled.add(operation);
    }, 60);
  }

  watchImports(listener: ImportProgressListener): Unsubscribe {
    this.importListeners.add(listener);
    return () => this.importListeners.delete(listener);
  }

  private static items(source: ImportSource): ImportItem[] {
    return Object.entries(MOCK_IMPORTS[source]).flatMap(([kind, count]) =>
      Array.from({ length: count }, (_, index) => ({
        id: `${source}-${kind}-${index}`,
        kind,
        name: kind === "instructions" ? "CLAUDE.md" : kind === "memory" ? `${mockTitle(kind, index)}.md` : mockTitle(kind, index),
        scope: index % 2 === 0 ? ("home" as const) : ("project" as const),
      })),
    );
  }

  listPlugins(): Promise<readonly PluginItem[]> {
    return this.later(() => this.plugins);
  }

  setPluginEnabled(id: string, enabled: boolean): Promise<void> {
    return this.later(() => {
      this.plugins = this.plugins.map((entry) =>
        entry.id === id ? { ...entry, enabled, status: enabled ? "running" : "disabled" } : entry,
      );
      this.changed("plugins");
    });
  }

  reloadPlugin(): Promise<void> {
    return this.later(() => this.changed("plugins"), 400);
  }

  uninstallPlugin(id: string): Promise<void> {
    return this.later(() => {
      this.plugins = this.plugins.filter((entry) => entry.id !== id);
      this.changed("plugins");
    });
  }

  installPlugin(path: string): Promise<void> {
    return this.later(() => {
      const name = path.split("/").filter(Boolean).pop() ?? "plugin";
      this.plugins = [...this.plugins, { id: `local.${name}`, name, version: "0.1.0", builtin: false, enabled: true, status: "running", reason: null }];
      this.changed("plugins");
    }, 600);
  }

  listThemes(): Promise<ThemeList> {
    return this.later(() => this.themes);
  }

  selectTheme(id: string | null): Promise<void> {
    return this.later(() => {
      this.themes = { ...this.themes, selected: id };
      this.changed("themes");
    });
  }

  listSkills(): Promise<readonly SkillItem[]> {
    return this.later(() => this.skills);
  }

  refreshSkills(): Promise<void> {
    return this.later(() => this.changed("skills"), 400);
  }

  setSkillEnabled(id: string, enabled: boolean): Promise<void> {
    return this.later(() => {
      this.skills = this.skills.map((skill) => (skill.id === id ? { ...skill, enabled } : skill));
      this.changed("skills");
    });
  }

  removeSkill(id: string): Promise<void> {
    return this.later(() => {
      this.skills = this.skills.filter((skill) => skill.id !== id);
      this.changed("skills");
    });
  }

  listFeatures(): Promise<readonly FeatureItem[]> {
    return this.later(() => this.features);
  }

  setFeature(id: string, enabled: boolean): Promise<void> {
    return this.later(() => {
      this.features = this.features.map((entry) => (entry.id === id ? { ...entry, enabled } : entry));
      this.changed("features");
    });
  }

  listChanges(): Promise<readonly ChangeItem[]> {
    return this.later(() => this.changes);
  }

  rollback(revision: string): Promise<void> {
    return this.later(() => {
      const target = this.changes.find((entry) => entry.revision === revision);
      if (!target) return;
      this.changes = [{ revision: revision.split("").reverse().join(""), description: `Roll back to ${target.description}`, at: Date.now() }, ...this.changes];
      this.changed("history");
    }, 500);
  }

  getPolicy(): Promise<Policy> {
    return this.later(() => this.policy);
  }

  setPolicy(policy: Policy): Promise<void> {
    return this.later(() => {
      this.policy = policy;
      this.changed("policy");
    });
  }

  setAgentMode(agentId: AgentId, mode: PermissionMode): Promise<void> {
    return this.later(() => {
      this.options.onAgentMode?.(agentId, mode);
      this.changed("policy");
    });
  }

  setAgentModel(agentId: AgentId, modelId: string): Promise<void> {
    return this.later(() => this.options.onAgentModel?.(agentId, modelId));
  }

  usageStatus(): Promise<UsageStatusView> {
    return this.later(() => this.usage);
  }

  configureUsage(settings: Partial<UsageSettings>): Promise<void> {
    return this.later(() => {
      const next = { ...this.usage.settings, ...settings };
      const providers = this.usage.providers.map((entry) => ({
        ...entry,
        windows: entry.windows.map((window) => ({
          ...window,
          limit: next.plans.find((plan) => plan.provider === entry.provider && plan.window === window.id)?.percent ?? null,
        })),
      }));
      this.usage = { ...this.usage, settings: next, providers };
      this.changed("usage");
    });
  }

  resumeUsage(): Promise<void> {
    return this.later(() => {
      if (!this.usage.paused) throw new WorkspaceCommandError({ key: "backend.usage.notPaused" });
      this.usage = { ...this.usage, paused: false };
      this.changed("usage");
    });
  }

  sandboxAvailable(): Promise<boolean> {
    return this.later(() => true);
  }

  telemetry(): Promise<TelemetryStatus> {
    return this.later(() => this.telemetryState);
  }

  setTelemetry(enabled: boolean): Promise<void> {
    return this.later(() => {
      this.telemetryState = { ...this.telemetryState, enabled };
      this.changed("telemetry");
    });
  }

  createFeedback(): Promise<FeedbackBundle> {
    return this.later(() => ({ id: "f1", folder: "~/.endash/feedback/f1" }), 400);
  }

  sendFeedback(): Promise<void> {
    return this.later(() => {
      throw new WorkspaceCommandError({ key: "backend.feedback.noEndpoint" });
    }, 400);
  }

  subscribe(listener: ServicesListener): Unsubscribe {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  dispose(): void {
    this.listeners.clear();
  }

  private memory(id: string, title: string, content: string, updated: number, importance: number): MemoryEntry {
    return { id, title, content, updated, importance, entities: [], score: null };
  }

  private changed(topic: ServicesTopic): void {
    for (const listener of this.listeners) listener(topic);
  }

  private later<T>(task: () => T, delayMs = 180): Promise<T> {
    return new Promise((resolve, reject) => {
      this.clock.after(delayMs, () => {
        try {
          resolve(task());
        } catch (error) {
          reject(error);
        }
      });
    });
  }
}

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
