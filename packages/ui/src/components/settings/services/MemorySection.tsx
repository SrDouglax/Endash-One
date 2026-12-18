import { Eraser, Search, Undo2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import type { MemoryEntry } from "../../../data/ServicesSource";
import { useI18n, useRuntime } from "../../../runtime/context";
import { Button } from "../../common/Button";
import { Empty, Loading, Row, Rows, Section } from "./kit";

export function MemorySection() {
  const runtime = useRuntime();
  const { t, format } = useI18n();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<readonly MemoryEntry[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [forgotten, setForgotten] = useState<ReadonlySet<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);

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
    if (ok) setForgotten((current) => new Set(current).add(entry.id));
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
                  <button type="button" className="ed-link" aria-expanded={open === entry.id} onClick={() => void recall(entry)}>
                    {entry.title}
                  </button>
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
    </Section>
  );
}
