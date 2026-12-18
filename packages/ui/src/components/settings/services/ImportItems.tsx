import { useId } from "react";
import { importKind } from "../../../data/importKinds";
import type { ImportItem } from "../../../data/ServicesSource";
import { useI18n } from "../../../runtime/context";

export interface ImportItemsProps {
  readonly items: readonly ImportItem[];
  readonly selected: ReadonlySet<string>;
  readonly onChange: (selected: ReadonlySet<string>) => void;
}

export function ImportItems({ items, selected, onChange }: ImportItemsProps) {
  const { t } = useI18n();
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
    <div className="ed-import-items">
      {[...groups.entries()].map(([kind, entries]) => (
        <ImportGroup key={kind} kind={kind} entries={entries} selected={selected} onSet={set} label={t(`services.imports.kind.${importKind(kind)}`, { count: entries.length })} />
      ))}
    </div>
  );
}

function ImportGroup({
  kind,
  entries,
  selected,
  onSet,
  label,
}: {
  readonly kind: string;
  readonly entries: readonly ImportItem[];
  readonly selected: ReadonlySet<string>;
  readonly onSet: (ids: readonly string[], on: boolean) => void;
  readonly label: string;
}) {
  const { t } = useI18n();
  const id = useId();
  const ids = entries.map((entry) => entry.id);
  const chosen = ids.filter((value) => selected.has(value)).length;
  return (
    <fieldset className="ed-import-items__group" data-kind={kind}>
      <legend className="ed-visually-hidden">{label}</legend>
      <label className="ed-check ed-import-items__all">
        <input
          type="checkbox"
          checked={chosen === ids.length}
          ref={(input) => {
            if (input) input.indeterminate = chosen > 0 && chosen < ids.length;
          }}
          aria-describedby={id}
          onChange={(event) => onSet(ids, event.target.checked)}
        />
        <span className="ed-row__title">{label}</span>
      </label>
      <span id={id} className="ed-visually-hidden">
        {t("services.imports.selectedOf", { count: chosen, total: ids.length })}
      </span>
      <ul className="ed-import-items__list">
        {entries.map((entry) => (
          <li key={entry.id}>
            <label className="ed-check">
              <input type="checkbox" checked={selected.has(entry.id)} onChange={(event) => onSet([entry.id], event.target.checked)} />
              <span className="ed-row__main">
                <span className="ed-import-items__name">{entry.name}</span>
                <span className="ed-row__meta">{t(`services.imports.scope.${entry.scope}`)}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}
