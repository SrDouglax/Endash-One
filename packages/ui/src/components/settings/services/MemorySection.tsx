import { Checkbox } from "../../common/Checkbox";
import { Eraser, FileText, Search, Undo2, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import type { MemoryEntry } from "../../../data/ServicesSource";
import type { AgentId } from "../../../data/types";
import { useI18n, useRuntime, useWorkspace } from "../../../runtime/context";
import { Button } from "../../common/Button";
import { AgentSelect, Empty, Group, Loading, Row, Rows, Section, useServiceData } from "./kit";

const KNOWN_FILES: Readonly<Record<string, "claude" | "agents">> = {
  "CLAUDE.md": "claude",
  "AGENTS.md": "agents",
};

function fileName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

export function MemorySection() {
  const runtime = useRuntime();
  const { t, format } = useI18n();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<readonly MemoryEntry[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [forgotten, setForgotten] = useState<ReadonlySet<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const [chosen, setChosen] = useState<ReadonlyMap<string, string>>(new Map());

  const choose = (entry: MemoryEntry, on: boolean) =>
    setChosen((current) => {
      const next = new Map(current);
      if (on) next.set(entry.id, entry.title);
      else next.delete(entry.id);
      return next;
    });

  const search = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!query.trim()) return;
    setSearching(true);
    const found = await runtime.services.run((source) => source.searchMemory(query));
    setSearching(false);
    setResults(found ?? []);
  };

  const recall = async (entry: MemoryEntry) => {
    if (open === entry.id) {
      setOpen(null);
      return;
    }
    const full = await runtime.services.run((source) => source.recallMemory(entry.id));
    if (full) setResults((current) => current?.map((candidate) => (candidate.id === full.id ? { ...full, score: candidate.score } : candidate)) ?? null);
    setOpen(entry.id);
  };

  const forget = async (entry: MemoryEntry) => {
    const ok = await runtime.services.attempt((source) => source.forgetMemory(entry.id), t("services.memory.forgotten", { title: entry.title }));
    if (ok) {
      setForgotten((current) => new Set(current).add(entry.id));
      choose(entry, false);
    }
  };

  const undo = async (entry: MemoryEntry) => {
    const outcome = await runtime.services.load((source) => source.undoMemory(entry.id));
    if (!outcome) return;
    if (!outcome.ok) {
      runtime.view.toast(t("toast.failed", { reason: outcome.error }), "danger", 5200);
      return;
    }
    const restored = outcome.value;
    if (!restored) {
      setForgotten((current) => new Set(current).add(entry.id));
      choose(entry, false);
      runtime.view.toast(t("services.memory.undoneToNothing", { title: entry.title }));
      return;
    }
    setForgotten((current) => {
      const next = new Set(current);
      next.delete(entry.id);
      return next;
    });
    setResults((current) => current?.map((candidate) => (candidate.id === restored.id ? { ...restored, score: candidate.score } : candidate)) ?? null);
    runtime.view.toast(t("services.memory.undone", { title: entry.title }));
  };

  return (
    <Section id="ed-memory-title" title={t("services.memory.title")} detail={t("services.memory.detail")}>
      <form className="ed-form__inline" role="search" onSubmit={search}>
        <input
          className="ed-input"
          type="search"
          value={query}
          placeholder={t("services.memory.placeholder")}
          aria-label={t("services.memory.search")}
          onChange={(event) => setQuery(event.target.value)}
        />
        <Button type="submit" size="sm" icon={Search} busy={searching} disabled={!query.trim()}>
          {t("services.memory.search")}
        </Button>
      </form>
      <EmbeddingNote />
      {searching && !results ? <Loading /> : null}
      {results && results.length === 0 ? <Empty>{t("services.memory.none")}</Empty> : null}
      {results && results.length > 0 ? (
        <Rows label={t("services.memory.results", { count: results.length })}>
          {results.map((entry) => {
            const gone = forgotten.has(entry.id);
            return (
              <Row
                key={entry.id}
                muted={gone}
                title={
                  <span className="ed-memory-pick">
                    <Checkbox
                      checked={chosen.has(entry.id)}
                      disabled={gone}
                      aria-label={t("services.memory.select", { title: entry.title })}
                      onChange={(event) => choose(entry, event.target.checked)}
                    />
                    <button type="button" className="ed-link" aria-expanded={open === entry.id} onClick={() => void recall(entry)}>
                      {entry.title}
                    </button>
                  </span>
                }
                meta={[
                  t("services.memory.updated", { time: format.relativeTime(entry.updated) }),
                  entry.score !== null ? t("services.memory.match", { percent: Math.round(entry.score * 100) }) : null,
                  gone ? t("services.memory.isForgotten") : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                body={<p className={open === entry.id ? "ed-row__text" : "ed-row__text ed-row__text--clamp"}>{entry.content}</p>}
                actions={
                  gone ? (
                    <Button size="sm" icon={Undo2} onClick={() => void undo(entry)}>
                      {t("services.memory.undo")}
                    </Button>
                  ) : (
                    <>
                      <Button size="sm" tone="ghost" icon={Undo2} onClick={() => void undo(entry)}>
                        {t("services.memory.undoLast")}
                      </Button>
                      <Button size="sm" tone="ghost" icon={Eraser} onClick={() => void forget(entry)}>
                        {t("services.memory.forget")}
                      </Button>
                    </>
                  )
                }
              />
            );
          })}
        </Rows>
      ) : null}
      <InstructionsGroup chosen={chosen} onClear={() => setChosen(new Map())} />
    </Section>
  );
}

function EmbeddingNote() {
  const { t } = useI18n();
  const settings = useServiceData(["embedding"], async (source) => ({ embedding: await source.memorySettings() }), "embedding");
  if (!settings.data) return null;
  const embedding = settings.data.embedding;
  return (
    <p className="ed-field__hint">
      {embedding ? t("services.memory.semantic", { model: embedding.model, provider: embedding.provider }) : t("services.memory.keyword")}
    </p>
  );
}

interface Generated {
  readonly agentName: string;
  readonly files: readonly string[];
}

function InstructionsGroup({ chosen, onClear }: { readonly chosen: ReadonlyMap<string, string>; readonly onClear: () => void }) {
  const runtime = useRuntime();
  const { t } = useI18n();
  const mainAgentId = useWorkspace((state) => state.mainAgentId);
  const agents = useWorkspace((state) => state.agents);
  const [picked, setPicked] = useState<AgentId | null>(null);
  const [busy, setBusy] = useState(false);
  const [generated, setGenerated] = useState<Generated | null>(null);
  const agentId = picked ?? mainAgentId;
  const agentName = agentId ? (agents[agentId]?.name ?? null) : null;
  const count = chosen.size;

  const generate = async () => {
    if (!agentId || !agentName || count === 0) return;
    setBusy(true);
    setGenerated(null);
    const files = await runtime.services.run((source) => source.generateInstructions(agentId, [...chosen.keys()]));
    setBusy(false);
    if (!files) return;
    setGenerated({ agentName, files });
    runtime.view.toast(t("services.memory.generated", { count, name: agentName }));
    onClear();
  };

  return (
    <Group title={t("services.memory.generate")} detail={t("services.memory.generateDetail")}>
      <div className="ed-form">
        <div className="ed-form__row">
          <AgentSelect
            value={agentId}
            label={t("services.memory.generateAgent")}
            onChange={(value) => {
              setPicked(value);
              setGenerated(null);
            }}
          />
        </div>
        {count > 0 ? (
          <p className="ed-field__hint">{[...chosen.values()].join(", ")}</p>
        ) : (
          <p className="ed-field__hint">{t("services.memory.generateEmpty")}</p>
        )}
        <div className="ed-form__actions">
          {count > 0 ? (
            <Button size="sm" tone="ghost" icon={X} onClick={onClear}>
              {t("services.memory.clearSelection")}
            </Button>
          ) : null}
          <Button size="sm" tone="primary" icon={FileText} busy={busy} disabled={!agentName || count === 0} onClick={() => void generate()}>
            {t("services.memory.generateRun")}
          </Button>
        </div>
      </div>
      {generated ? (
        <div className="ed-callout ed-callout--stack" role="status">
          <p>{t("services.memory.generatedSummary", { name: generated.agentName })}</p>
          <ul className="ed-facts">
            {generated.files.map((file) => {
              const name = fileName(file);
              const known = KNOWN_FILES[name];
              return (
                <li key={file} className="ed-facts__item">
                  <code className="ed-code">{name}</code>
                  {known ? <span className="ed-field__hint">{t(`services.memory.generatedFile.${known}`)}</span> : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </Group>
  );
}
