import { useEffect, useId, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ChevronDown } from "lucide-react";
import { Checkbox } from "../../common/Checkbox";
import { importKind } from "../../../data/importKinds";
import type { ImportItem } from "../../../data/ServicesSource";
import type { ImportPick } from "../../../data/ImportPick";
import { useI18n } from "../../../runtime/context";
import { useCollapse } from "../../../motion/Collapse";

export interface ImportMore {
  readonly loading: boolean;
  readonly load: () => void;
}

export interface ImportItemsProps {
  readonly items: readonly ImportItem[];
  readonly counts: Readonly<Record<string, number>>;
  readonly pick: ImportPick;
  readonly onChange: (pick: ImportPick) => void;
  readonly more: ImportMore | null;
}

const PREVIEW = 6;
const PLAIN = /\.(md|mdx|txt|jsonl|json|toml|yaml|yml)$/i;
const ENTRY = /^(skill|readme|index)\.md$/i;

const STAMP = /(\d{4})-(\d{2})-(\d{2})T(\d{2})[-:](\d{2})[-:](\d{2})/;
const LEADING_STAMP = /^(\d{4}-?\d{2}-?\d{2}(T\d{2}[-:]?\d{2}[-:]?\d{2}Z?)?|\d{8,14})[-_]+/;

function stampOf(name: string): number {
  const stamp = STAMP.exec(name);
  if (!stamp) return 0;
  const [year = 0, month = 1, day = 1, hour = 0, minute = 0, second = 0] = stamp.slice(1).map(Number);
  return new Date(year, month - 1, day, hour, minute, second).getTime();
}

export function friendlyName(name: string, kind: string, when: (at: number) => string, index: string): string {
  const parts = name.split(/[\\/]/).filter(Boolean);
  const last = parts.at(-1) ?? name;
  if (ENTRY.test(last) && parts.length > 1) return parts.at(-2) ?? last;
  if (kind === "memory" && /^memory\.md$/i.test(last)) return index;
  if (/^[A-Z][A-Z0-9_-]*\.md$/.test(last)) return last;
  const at = kind === "session" ? stampOf(last) : 0;
  if (at) return when(at);
  const bare = last.replace(PLAIN, "");
  if (kind === "skill") return bare;
  const words = bare.replace(LEADING_STAMP, "").replace(/[-_]+/g, " ").trim();
  const title = words || bare;
  return title.charAt(0).toLocaleUpperCase() + title.slice(1);
}

export function ImportItems({ items, counts, pick, onChange, more }: ImportItemsProps) {
  const kinds = Object.keys(counts).filter((kind) => (counts[kind] ?? 0) > 0);
  return (
    <ul className="ed-import-items">
      {kinds.map((kind) => (
        <ImportGroup
          key={kind}
          kind={kind}
          total={counts[kind] ?? 0}
          entries={items.filter((item) => item.kind === kind)}
          pick={pick}
          onChange={onChange}
          more={more}
        />
      ))}
    </ul>
  );
}

function ImportGroup({
  kind,
  total,
  entries,
  pick,
  onChange,
  more,
}: {
  readonly kind: string;
  readonly total: number;
  readonly entries: readonly ImportItem[];
  readonly pick: ImportPick;
  readonly onChange: (pick: ImportPick) => void;
  readonly more: ImportMore | null;
}) {
  const { t, format } = useI18n();
  const panel = useId();
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const collapse = useCollapse();
  const chosen = pick.chosen(kind, entries, total);
  const group = importKind(kind);
  const label = t(`services.imports.group.${group === "other" ? "misc" : group}`);
  const long = total > PREVIEW + 2;
  const ordered = kind === "session" ? [...entries].sort((a, b) => stampOf(b.name) - stampOf(a.name)) : entries;
  const shown = all || !long ? ordered : ordered.slice(0, PREVIEW);
  const partial = entries.length < total && more !== null;
  const starving = open && partial && entries.length < Math.min(PREVIEW, total);
  useEffect(() => {
    if (starving && !more?.loading) more?.load();
  }, [starving, more]);
  const showMore = () => {
    if (!all) setAll(true);
    if (partial && !more.loading) more.load();
  };

  return (
    <li className="ed-import-group" data-open={open || undefined}>
      <div className="ed-import-group__head">
        <Checkbox
          checked={chosen === total}
          indeterminate={chosen > 0 && chosen < total}
          aria-label={`${label}, ${t("services.imports.selectedOf", { count: chosen, total })}`}
          onChange={(event) => onChange(pick.withKind(kind, entries, event.target.checked))}
        />
        <button type="button" className="ed-import-group__toggle" aria-expanded={open} aria-controls={panel} onClick={() => setOpen((value) => !value)}>
          <span className="ed-import-group__name">{label}</span>
          <span className="ed-import-group__count">{chosen === total ? total : t("services.imports.selectedOf", { count: chosen, total })}</span>
          <ChevronDown className="ed-import-group__chevron" aria-hidden="true" />
        </button>
      </div>
      <AnimatePresence initial={false}>
        {open ? (
          <motion.div key="items" id={panel} className="ed-import-group__panel" {...collapse}>
            {entries.length === 0 && more?.loading ? <p className="ed-import-group__wait">{t("services.imports.loadingMore")}</p> : null}
            <ul className="ed-import-group__items">
              {shown.map((entry) => (
                <li key={entry.id}>
                  <label className="ed-import-item" title={entry.name}>
                    <Checkbox checked={pick.has(entry)} onChange={(event) => onChange(pick.withItem(entry, entries, event.target.checked))} />
                    <span className="ed-import-item__name">{friendlyName(entry.name, entry.kind, (at) => format.absoluteTime(at), t("services.imports.memoryIndex"))}</span>
                    {entry.scope === "project" ? <span className="ed-import-item__where">{t("services.imports.scope.project")}</span> : null}
                  </label>
                </li>
              ))}
            </ul>
            {long ? (
              <div className="ed-import-group__foot">
                {all && partial ? (
                  <>
                    <button type="button" className="ed-import-group__more" disabled={more.loading} onClick={() => more.load()}>
                      {more.loading ? t("services.imports.loadingMore") : t("services.imports.loadMore")}
                      <ChevronDown className="ed-import-group__more-icon" aria-hidden="true" />
                    </button>
                    <span className="ed-import-group__loaded">{t("services.imports.loaded", { count: format.number(entries.length), total: format.number(total) })}</span>
                  </>
                ) : (
                  <button type="button" className="ed-import-group__more" data-open={all || undefined} onClick={() => (all ? setAll(false) : showMore())}>
                    {all ? t("services.imports.showLess") : t("services.imports.showAll", { count: total })}
                    <ChevronDown className="ed-import-group__more-icon" aria-hidden="true" />
                  </button>
                )}
              </div>
            ) : null}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </li>
  );
}
