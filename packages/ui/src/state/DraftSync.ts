import type { AttachmentStore, DraftStore, Unsubscribe, UploadedAttachment } from "../data/AgentWorkspaceSource";
import type { AgentId } from "../data/types";
import type { ComposerAttachment, ComposerDraft, ViewStore } from "./ViewStore";

interface Saved {
  readonly text: string;
  readonly ids: string;
}

const SAVE_DELAY = 700;

export class DraftSync {
  private readonly loaded = new Set<AgentId>();
  private readonly saved = new Map<AgentId, Saved>();
  private readonly timers = new Map<AgentId, ReturnType<typeof setTimeout>>();
  private readonly previews = new Map<string, string>();
  private applying = false;
  private detachView: Unsubscribe = () => undefined;
  private detachChanges: Unsubscribe = () => undefined;

  constructor(
    private readonly view: ViewStore,
    private readonly drafts: DraftStore | null,
    private readonly attachments: AttachmentStore | null,
    private readonly fail: (error: unknown) => void,
  ) {}

  start(): void {
    this.stop();
    if (!this.drafts) return;
    const drafts = this.drafts;
    this.detachChanges = drafts.onChanged((agentId) => {
      if (this.timers.has(agentId)) return;
      void this.reload(agentId);
    });
    this.detachView = this.view.api.subscribe((state, previous) => {
      if (this.applying || state.drafts === previous.drafts) return;
      for (const agentId of new Set([...Object.keys(state.drafts), ...Object.keys(previous.drafts)])) {
        if (state.drafts[agentId] !== previous.drafts[agentId] && this.loaded.has(agentId)) this.schedule(agentId);
      }
    });
  }

  stop(): void {
    this.detachView();
    this.detachChanges();
    this.detachView = () => undefined;
    this.detachChanges = () => undefined;
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
  }

  dispose(): void {
    this.stop();
    for (const url of this.previews.values()) URL.revokeObjectURL(url);
    this.previews.clear();
  }

  get uploads(): boolean {
    return this.attachments !== null;
  }

  accepts(agentId: AgentId): string | undefined {
    const types = this.attachments?.accepts(agentId);
    return types && types.length > 0 ? types.join(",") : undefined;
  }

  ensure(agentId: AgentId): void {
    if (!this.drafts || this.loaded.has(agentId)) return;
    this.loaded.add(agentId);
    void this.reload(agentId);
  }

  async attach(agentId: AgentId, files: readonly File[]): Promise<void> {
    const entries = files.map((file, index) => ({
      file,
      entry: {
        key: `${file.name}-${file.size}-${Date.now()}-${index}`,
        name: file.name,
        kind: file.type.startsWith("image/") ? ("image" as const) : ("file" as const),
        size: file.size,
        path: null,
        status: this.attachments ? ("uploading" as const) : ("ready" as const),
        preview: file.type.startsWith("image/") ? this.remember(`local:${file.name}:${file.size}:${index}:${Date.now()}`, file) : null,
      } satisfies ComposerAttachment,
    }));
    this.change(agentId, (draft) => ({ ...draft, attachments: [...draft.attachments, ...entries.map(({ entry }) => entry)] }));
    const store = this.attachments;
    if (!store) return;
    await Promise.all(
      entries.map(async ({ file, entry }) => {
        try {
          const uploaded = await store.upload(agentId, file);
          this.patch(agentId, entry.key, { id: uploaded.id, status: "ready", size: uploaded.size, name: uploaded.name });
        } catch (error) {
          this.patch(agentId, entry.key, { status: "failed" });
          this.fail(error);
        }
      }),
    );
  }

  remove(agentId: AgentId, key: string): void {
    const draft = this.view.draft(agentId);
    const target = draft.attachments.find((item) => item.key === key);
    this.change(agentId, (current) => ({ ...current, attachments: current.attachments.filter((item) => item.key !== key) }));
    if (target?.preview) URL.revokeObjectURL(target.preview);
    if (target?.id && this.attachments) void this.attachments.discard(agentId, target.id).catch(() => undefined);
  }

  draftRevision(agentId: AgentId): number {
    return this.drafts?.revision(agentId) ?? 0;
  }

  async flush(agentId: AgentId): Promise<void> {
    const timer = this.timers.get(agentId);
    if (!timer) return;
    clearTimeout(timer);
    this.timers.delete(agentId);
    await this.save(agentId);
  }

  async commit(agentId: AgentId, text: string, ids: readonly string[]): Promise<void> {
    const drafts = this.drafts;
    if (!drafts) return;
    const timer = this.timers.get(agentId);
    if (timer) clearTimeout(timer);
    this.timers.delete(agentId);
    const next: Saved = { text, ids: ids.join(",") };
    const previous = this.saved.get(agentId);
    if (previous && previous.text === next.text && previous.ids === next.ids) return;
    if (!text && ids.length === 0) await drafts.clear(agentId);
    else await drafts.save(agentId, text, ids);
    this.saved.set(agentId, next);
  }

  sent(agentId: AgentId): void {
    const timer = this.timers.get(agentId);
    if (timer) clearTimeout(timer);
    this.timers.delete(agentId);
    this.saved.set(agentId, { text: "", ids: "" });
  }

  private schedule(agentId: AgentId): void {
    const existing = this.timers.get(agentId);
    if (existing) clearTimeout(existing);
    this.timers.set(
      agentId,
      setTimeout(() => {
        this.timers.delete(agentId);
        void this.save(agentId);
      }, SAVE_DELAY),
    );
  }

  private async save(agentId: AgentId): Promise<void> {
    const drafts = this.drafts;
    if (!drafts) return;
    const draft = this.view.draft(agentId);
    if (draft.attachments.some((item) => item.status === "uploading")) {
      this.schedule(agentId);
      return;
    }
    const ids = draft.attachments.flatMap((item) => (item.id ? [item.id] : []));
    const next: Saved = { text: draft.text, ids: ids.join(",") };
    const previous = this.saved.get(agentId);
    if (previous && previous.text === next.text && previous.ids === next.ids) return;
    try {
      if (!next.text && ids.length === 0) await drafts.clear(agentId);
      else await drafts.save(agentId, next.text, ids);
      this.saved.set(agentId, next);
    } catch {
      await this.reload(agentId, true);
    }
  }

  private async reload(agentId: AgentId, keepLocal = false): Promise<void> {
    const drafts = this.drafts;
    if (!drafts) return;
    try {
      const stored = await drafts.load(agentId);
      const local = this.view.draft(agentId);
      const ids = stored.attachments.map((item) => item.id).join(",");
      this.saved.set(agentId, { text: stored.text, ids });
      if (keepLocal && (local.text || local.attachments.length > 0)) {
        this.schedule(agentId);
        return;
      }
      if (this.timers.has(agentId)) return;
      this.apply(agentId, {
        text: stored.text,
        attachments: stored.attachments.map((item) => this.fromStored(agentId, item, local)),
      });
    } catch {
      return;
    }
  }

  private fromStored(agentId: AgentId, item: UploadedAttachment, local: ComposerDraft): ComposerAttachment {
    const existing = local.attachments.find((entry) => entry.id === item.id);
    if (existing) return existing;
    const entry: ComposerAttachment = { key: item.id, id: item.id, name: item.name, kind: item.kind, size: item.size, path: null, status: "ready", preview: null };
    if (item.kind === "image" && this.attachments) {
      const store = this.attachments;
      void store
        .content(agentId, item.id)
        .then((blob) => this.patch(agentId, entry.key, { preview: this.remember(item.id, blob) }, true))
        .catch(() => undefined);
    }
    return entry;
  }

  private remember(key: string, blob: Blob): string {
    const existing = this.previews.get(key);
    if (existing) return existing;
    const url = URL.createObjectURL(blob);
    this.previews.set(key, url);
    return url;
  }

  private patch(agentId: AgentId, key: string, change: Partial<ComposerAttachment>, quiet = false): void {
    const update = (draft: ComposerDraft): ComposerDraft => ({
      ...draft,
      attachments: draft.attachments.map((item) => (item.key === key ? { ...item, ...change } : item)),
    });
    if (quiet) this.apply(agentId, update(this.view.draft(agentId)));
    else this.change(agentId, update);
  }

  private change(agentId: AgentId, update: (draft: ComposerDraft) => ComposerDraft): void {
    this.view.setDraft(agentId, update(this.view.draft(agentId)));
  }

  private apply(agentId: AgentId, draft: ComposerDraft): void {
    this.applying = true;
    try {
      this.view.setDraft(agentId, draft);
    } finally {
      this.applying = false;
    }
  }
}

if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
