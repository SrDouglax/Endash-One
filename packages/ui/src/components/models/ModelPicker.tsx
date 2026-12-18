import { Check, Search } from "lucide-react";
import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { BrandIcon } from "../../icons/BrandIcon";
import { HARNESS_MARKS, PROVIDER_MARKS } from "../../icons/brandMarks";
import { useI18n } from "../../runtime/context";
import { matchesQuery, type PickerModel } from "./pickerModels";

export interface ModelPickerProps {
  readonly label: string;
  readonly hideLabel?: boolean;
  readonly tall?: boolean;
  readonly models: readonly PickerModel[];
  readonly value: string;
  readonly onChange: (modelId: string) => void;
}

interface ModelGroup {
  readonly key: string;
  readonly name: string;
  readonly models: readonly PickerModel[];
}

function groupModels(models: readonly PickerModel[]): readonly ModelGroup[] {
  const groups = new Map<string, PickerModel[]>();
  for (const model of models) {
    const name = model.harness?.name ?? model.source;
    const list = groups.get(name);
    if (list) list.push(model);
    else groups.set(name, [model]);
  }
  return [...groups].map(([name, list]) => ({ key: name, name, models: list }));
}

export function ModelPicker({ label, hideLabel = false, tall = false, models, value, onChange }: ModelPickerProps) {
  const { t, format } = useI18n();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const listId = useId();
  const labelId = useId();
  const listRef = useRef<HTMLDivElement>(null);
  const groups = useMemo(() => groupModels(models.filter((model) => matchesQuery(model, query))), [models, query]);
  const filtered = useMemo(() => groups.flatMap((group) => group.models), [groups]);
  const grouped = groups.length > 1;
  const active = filtered[Math.min(activeIndex, filtered.length - 1)];

  const move = (delta: number) => {
    if (filtered.length === 0) return;
    const next = (Math.min(activeIndex, filtered.length - 1) + delta + filtered.length) % filtered.length;
    setActiveIndex(next);
    listRef.current?.querySelector<HTMLElement>(`[data-index="${next}"]`)?.scrollIntoView({ block: "nearest" });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") move(1);
    else if (event.key === "ArrowUp") move(-1);
    else if (event.key === "Enter" && active) onChange(active.id);
    else return;
    event.preventDefault();
  };

  const price = (model: PickerModel) =>
    model.inputPerMillion === null || model.outputPerMillion === null
      ? t("models.included")
      : t("models.picker.price", { input: format.usd(model.inputPerMillion), output: format.usd(model.outputPerMillion) });

  const option = (model: PickerModel) => {
    const index = filtered.indexOf(model);
    const selected = model.id === value;
    const harnessMark = model.harness ? HARNESS_MARKS[model.harness.id] : null;
    const meta = [
      grouped ? null : model.harness ? t("harness.via", { name: model.harness.name }) : model.source,
      model.contextTokens ? t("models.contextTokens", { size: format.compact(model.contextTokens) }) : null,
      price(model),
    ]
      .filter(Boolean)
      .join(" · ");
    return (
      <div
        key={model.id}
        id={`${listId}-${model.id}`}
        role="option"
        aria-selected={selected}
        data-active={model === active || undefined}
        data-index={index}
        className="ed-picker__option"
        onMouseEnter={() => setActiveIndex(index)}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => onChange(model.id)}
      >
        <BrandIcon mark={harnessMark ?? PROVIDER_MARKS[model.provider]} size={16} />
        <span className="ed-picker__main">
          <span className="ed-picker__name">{model.name}</span>
          {meta ? <span className="ed-picker__meta">{meta}</span> : null}
        </span>
        {selected ? <Check className="ed-picker__check" aria-hidden="true" /> : null}
      </div>
    );
  };

  return (
    <div className="ed-field ed-picker" data-tall={tall || undefined}>
      <span id={labelId} className={hideLabel ? "ed-visually-hidden" : "ed-field__label"}>
        {label}
      </span>
      <div className="ed-picker__box">
        <div className="ed-picker__search">
          <Search aria-hidden="true" />
          <input
            className="ed-picker__input"
            role="combobox"
            aria-labelledby={labelId}
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={active ? `${listId}-${active.id}` : undefined}
            placeholder={t("models.searchPlaceholder")}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={onKeyDown}
          />
        </div>
        <div ref={listRef} id={listId} role="listbox" aria-labelledby={labelId} className="ed-picker__list">
          {filtered.length === 0 ? (
            <p className="ed-picker__empty">{t("models.empty")}</p>
          ) : grouped ? (
            groups.map((group, position) => (
              <div key={group.key} role="group" aria-labelledby={`${listId}-group-${position}`} className="ed-picker__group">
                <p id={`${listId}-group-${position}`} className="ed-picker__heading">
                  {group.name}
                </p>
                {group.models.map(option)}
              </div>
            ))
          ) : (
            filtered.map(option)
          )}
        </div>
      </div>
    </div>
  );
}
