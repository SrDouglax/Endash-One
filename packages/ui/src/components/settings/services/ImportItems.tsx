import { useId, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ChevronDown } from "lucide-react";
import { Checkbox } from "../../common/Checkbox";
import { importKind } from "../../../data/importKinds";
import type { ImportItem } from "../../../data/ServicesSource";
import { useI18n } from "../../../runtime/context";
import { EASE_IN_OUT } from "../../../motion/presets";

export interface ImportItemsProps {
  readonly items: readonly ImportItem[];
  readonly selected: ReadonlySet<string>;
  readonly onChange: (selected: ReadonlySet<string>) => void;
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

export const REVEAL = {
  initial: { height: 0, opacity: 0 },
  animate: { height: "auto", opacity: 1, transition: { height: { duration: 0.32, ease: EASE_IN_OUT }, opacity: { duration: 0.2, delay: 0.1 } } },
  exit: { height: 0, opacity: 0, transition: { height: { duration: 0.32, ease: EASE_IN_OUT }, opacity: { duration: 0.3, ease: EASE_IN_OUT } } },
} as const;

export function ImportItems({ items, selected, onChange }: ImportItemsProps) {
  const groups = new Map<string, ImportItem[]>();
  for (const item of items) groups.set(item.kind, [...(groups.get(item.kind) ?? []), item]);

  const set = (ids: readonly string[], on: boolean) => {
    const next = new Set(selected);
    for (const id of ids) {
      if (on) next.add(id);
      else next.delete(id);
    }
    onChange(next);
  };

  return (
    <ul className="ed-import-items">
      {[...groups.entries()].map(([kind, entries]) => (
        <ImportGroup key={kind} kind={kind} entries={entries} selected={selected} onSet={set} />
      ))}
    </ul>
  );
}

function ImportGroup({
  kind,
  entries,
  selected,
  onSet,
}: {
  readonly kind: string;
  readonly entries: readonly ImportItem[];
  readonly selected: ReadonlySet<string>;
  readonly onSet: (ids: readonly string[], on: boolean) => void;
}) {
  const { t, format } = useI18n();
  const panel = useId();
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const ids = entries.map((entry) => entry.id);
  const chosen = ids.filter((value) => selected.has(value)).length;
  const group = importKind(kind);
  const label = t(`services.imports.group.${group === "other" ? "misc" : group}`);
  const long = entries.length > PREVIEW + 2;
  const ordered = kind === "session" ? [...entries].sort((a, b) => stampOf(b.name) - stampOf(a.name)) : entries;
  const shown = all || !long ? ordered : ordered.slice(0, PREVIEW);

  return (
    <li className="ed-import-group" data-open={open || undefined}>
      <div className="ed-import-group__head">
        <Checkbox
          checked={chosen === ids.length}
          indeterminate={chosen > 0 && chosen < ids.length}
          aria-label={`${label}, ${t("services.imports.selectedOf", { count: chosen, total: ids.length })}`}
          onChange={(event) => onSet(ids, event.target.checked)}
        />
        <button type="button" className="ed-import-group__toggle" aria-expanded={open} aria-controls={panel} onClick={() => setOpen((value) => !value)}>
          <span className="ed-import-group__name">{label}</span>
          <span className="ed-import-group__count">{chosen === ids.length ? ids.length : t("services.imports.selectedOf", { count: chosen, total: ids.length })}</span>
          <ChevronDown className="ed-import-group__chevron" aria-hidden="true" />
        </button>
      </div>
      <AnimatePresence initial={false}>
        {open ? (
          <motion.div key="items" id={panel} className="ed-import-group__panel" {...REVEAL}>
            <ul className="ed-import-group__items">
              {shown.map((entry) => (
                <li key={entry.id}>
                  <label className="ed-import-item" title={entry.name}>
                    <Checkbox checked={selected.has(entry.id)} onChange={(event) => onSet([entry.id], event.target.checked)} />
                    <span className="ed-import-item__name">{friendlyName(entry.name, entry.kind, (at) => format.absoluteTime(at), t("services.imports.memoryIndex"))}</span>
                    {entry.scope === "project" ? <span className="ed-import-item__where">{t("services.imports.scope.project")}</span> : null}
                  </label>
                </li>
              ))}
            </ul>
            {long ? (
              <button type="button" className="ed-import-group__more" onClick={() => setAll((value) => !value)}>
                {all ? t("services.imports.showLess") : t("services.imports.showAll", { count: entries.length })}
              </button>
            ) : null}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </li>
  );
}
