import { Check, Search, Star } from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { BrandIcon } from "../../icons/BrandIcon";
import { HARNESS_MARKS, PROVIDER_MARKS, type BrandMark } from "../../icons/brandMarks";
import { useFavoriteModels, useI18n, useRuntime } from "../../runtime/context";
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
  readonly mark: BrandMark;
  readonly included: boolean;
  readonly models: readonly PickerModel[];
}

type PickerView = "all" | "favorites";

interface Thumb {
  readonly top: number;
  readonly height: number;
}

const ROW_LIMIT = { regular: 200, tall: 380, tallCompact: 230 };

function offsetIn(list: HTMLElement, element: HTMLElement): number {
  return element.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop;
}

function isIncluded(model: PickerModel): boolean {
  return Boolean(model.harness) || model.inputPerMillion === null || model.outputPerMillion === null;
}

function markOf(model: PickerModel): BrandMark {
  return (model.harness ? HARNESS_MARKS[model.harness.id] : null) ?? PROVIDER_MARKS[model.provider];
}

function groupModels(models: readonly PickerModel[]): readonly ModelGroup[] {
  const groups = new Map<string, PickerModel[]>();
  for (const model of models) {
    const name = model.harness?.name ?? model.source;
    const list = groups.get(name);
    if (list) list.push(model);
    else groups.set(name, [model]);
  }
  return [...groups].map(([name, list]) => ({ key: name, name, mark: markOf(list[0] as PickerModel), included: list.every(isIncluded), models: list }));
}

export function ModelPicker({ label, hideLabel = false, tall = false, models, value, onChange }: ModelPickerProps) {
  const runtime = useRuntime();
  const { t, format } = useI18n();
  const favorites = useFavoriteModels();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [view, setView] = useState<PickerView>(() => (models.some((model) => runtime.favorites.has(model.id)) ? "favorites" : "all"));
  const [current, setCurrent] = useState<string | null>(null);
  const [thumb, setThumb] = useState<Thumb | null>(null);
  const [height, setHeight] = useState<number | null>(null);
  const [frame, setFrame] = useState(0);
  const listId = useId();
  const labelId = useId();
  const listRef = useRef<HTMLDivElement>(null);
  const placed = useRef(false);

  const allGroups = useMemo(() => groupModels(models), [models]);
  const shown = useMemo(() => {
    const matching = models.filter((model) => matchesQuery(model, query));
    return view === "favorites" ? matching.filter((model) => favorites.includes(model.id)) : matching;
  }, [models, query, view, favorites]);
  const groups = useMemo(() => (view === "favorites" ? [] : groupModels(shown)), [shown, view]);
  const grouped = view === "all" && groups.length > 1;
  const filtered = useMemo(() => (grouped ? groups.flatMap((group) => group.models) : shown), [grouped, groups, shown]);
  const active = filtered[Math.min(activeIndex, filtered.length - 1)];

  const measure = useCallback(() => {
    const list = listRef.current;
    if (!list) return;
    const overflow = list.scrollHeight - list.clientHeight;
    if (overflow <= 1) {
      setThumb(null);
    } else {
      const size = Math.max(28, (list.clientHeight / list.scrollHeight) * list.clientHeight);
      setThumb({ top: (list.scrollTop / overflow) * (list.clientHeight - size), height: size });
    }
    if (!grouped) return;
    const groupsInList = [...list.querySelectorAll<HTMLElement>(".ed-picker__group")];
    const top = list.scrollTop;
    let inView = groupsInList[0]?.dataset.key ?? null;
    for (const group of groupsInList) {
      if (offsetIn(list, group) <= top + 1) inView = group.dataset.key ?? inView;
    }
    const last = groupsInList[groupsInList.length - 1];
    if (overflow > 1 && top >= overflow - 1 && last && offsetIn(list, last) < top + list.clientHeight / 2) inView = last.dataset.key ?? inView;
    setCurrent(inView);
  }, [grouped]);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const fit = () => {
      const limit = tall ? (window.innerHeight < 760 ? ROW_LIMIT.tallCompact : ROW_LIMIT.tall) : ROW_LIMIT.regular;
      const rows = [...list.querySelectorAll<HTMLElement>("[data-row]")];
      let total = 0;
      for (const row of rows) {
        const next = total + row.offsetHeight;
        if (next > limit) break;
        total = next;
      }
      const content = rows.reduce((sum, row) => sum + row.offsetHeight, 0);
      const next = content <= limit ? null : Math.max(total, 50);
      setHeight(next);
      setFrame((largest) => Math.min(next ?? limit, Math.max(largest, next ?? content)));
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [tall, filtered, grouped]);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list || placed.current || height === null) return;
    placed.current = true;
    const selected = list.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!selected) return;
    const offset = offsetIn(list, selected);
    const heading = grouped ? 30 : 0;
    if (offset + selected.offsetHeight > list.scrollTop + list.clientHeight || offset < list.scrollTop + heading) {
      list.scrollTop = Math.max(0, offset - heading);
    }
  }, [height, grouped]);

  useLayoutEffect(() => {
    measure();
  }, [measure, height, filtered]);

  useEffect(() => {
    const list = listRef.current;
    if (!list || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => measure());
    observer.observe(list);
    return () => observer.disconnect();
  }, [measure]);

  const reveal = (index: number) => {
    const list = listRef.current;
    const row = list?.querySelector<HTMLElement>(`[data-index="${index}"]`);
    if (!list || !row) return;
    const heading = grouped ? 30 : 0;
    const offset = offsetIn(list, row);
    if (offset < list.scrollTop + heading) list.scrollTop = offset - heading;
    else if (offset + row.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = offset + row.offsetHeight - list.clientHeight;
  };

  const move = (delta: number) => {
    if (filtered.length === 0) return;
    const next = (Math.min(activeIndex, filtered.length - 1) + delta + filtered.length) % filtered.length;
    setActiveIndex(next);
    reveal(next);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") move(1);
    else if (event.key === "ArrowUp") move(-1);
    else if (event.key === "Enter" && active) onChange(active.id);
    else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "d" && active) runtime.favorites.toggle(active.id);
    else return;
    event.preventDefault();
  };

  const jump = (key: string) => {
    const go = () => {
      const list = listRef.current;
      const group = [...(list?.querySelectorAll<HTMLElement>(".ed-picker__group") ?? [])].find((element) => element.dataset.key === key);
      if (list && group) list.scrollTop = offsetIn(list, group);
      setCurrent(key);
    };
    if (view !== "all" || query) {
      setView("all");
      setQuery("");
      setActiveIndex(0);
      requestAnimationFrame(go);
    } else {
      go();
    }
  };

  const price = (model: PickerModel) =>
    model.harness || model.inputPerMillion === null || model.outputPerMillion === null
      ? t("models.included")
      : t("models.picker.price", { input: format.usd(model.inputPerMillion), output: format.usd(model.outputPerMillion) });

  const option = (model: PickerModel, group?: ModelGroup) => {
    const index = filtered.indexOf(model);
    const selected = model.id === value;
    const favorite = favorites.includes(model.id);
    const meta = [
      grouped ? null : model.harness ? t("harness.via", { name: model.harness.name }) : model.source,
      model.contextTokens ? t("models.contextTokens", { size: format.compact(model.contextTokens) }) : null,
      group?.included ? null : price(model),
    ]
      .filter(Boolean)
      .join(" · ");
    return (
      <div key={model.id} className="ed-picker__row" data-row="" role="none">
        <div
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
          {group ? null : <BrandIcon mark={markOf(model)} size={16} />}
          <span className="ed-picker__main">
            <span className="ed-picker__name">{model.name}</span>
            {meta ? <span className="ed-picker__meta">{meta}</span> : null}
          </span>
          {selected ? <Check className="ed-picker__check" aria-hidden="true" /> : null}
        </div>
        <button
          type="button"
          tabIndex={-1}
          className="ed-picker__star"
          data-on={favorite || undefined}
          aria-pressed={favorite}
          aria-label={favorite ? t("models.favorite.remove", { name: model.name }) : t("models.favorite.add", { name: model.name })}
          title={favorite ? t("models.favorite.removeHint") : t("models.favorite.addHint")}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => runtime.favorites.toggle(model.id)}
        >
          <Star aria-hidden="true" />
        </button>
      </div>
    );
  };

  const empty = view === "favorites" && !query ? t("models.favorite.empty") : t("models.empty");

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
        <div className="ed-picker__body">
          <nav className="ed-picker__rail" aria-label={t("models.rail")}>
            <button
              type="button"
              className="ed-picker__jump"
              aria-pressed={view === "favorites"}
              aria-label={t("models.favorite.view")}
              title={t("models.favorite.view")}
              onClick={() => {
                setView((currentView) => (currentView === "favorites" ? "all" : "favorites"));
                setActiveIndex(0);
                if (listRef.current) listRef.current.scrollTop = 0;
              }}
            >
              <Star aria-hidden="true" />
            </button>
            {allGroups.length > 1
              ? allGroups.map((group) => (
                  <button
                    key={group.key}
                    type="button"
                    className="ed-picker__jump"
                    aria-current={view === "all" && current === group.key ? "true" : undefined}
                    aria-label={group.name}
                    title={group.name}
                    onClick={() => jump(group.key)}
                  >
                    <BrandIcon mark={group.mark} size={16} />
                  </button>
                ))
              : null}
          </nav>
          <div className="ed-picker__viewport">
            <div
              ref={listRef}
              id={listId}
              role="listbox"
              aria-labelledby={labelId}
              className="ed-picker__list"
              style={{ height: height ?? undefined, minHeight: frame || undefined }}
              onScroll={measure}
            >
              {filtered.length === 0 ? (
                <p className="ed-picker__empty">{empty}</p>
              ) : grouped ? (
                groups.map((group, position) => (
                  <div key={group.key} role="group" aria-labelledby={`${listId}-group-${position}`} className="ed-picker__group" data-key={group.key}>
                    <p id={`${listId}-group-${position}`} className="ed-picker__heading" data-row="">
                      {group.name}
                      {group.included ? <span className="ed-picker__note">{t("models.included")}</span> : null}
                    </p>
                    {group.models.map((model) => option(model, group))}
                  </div>
                ))
              ) : (
                filtered.map((model) => option(model))
              )}
            </div>
            {thumb ? <span className="ed-picker__thumb" aria-hidden="true" style={{ height: thumb.height, transform: `translateY(${thumb.top}px)` }} /> : null}
          </div>
        </div>
      </div>
    </div>
  );
}
