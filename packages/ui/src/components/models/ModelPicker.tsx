import { Check, Search, Star } from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { BrandIcon } from "../../icons/BrandIcon";
import { COMPANY_MARKS, HARNESS_MARKS, PROVIDER_MARKS, type BrandMark } from "../../icons/brandMarks";
import { ProviderCompanies } from "../../data/providerCompanies";
import { isSubscriptionHarness } from "../../data/subscriptionHarness";
import type { ProviderId } from "../../data/types";
import { motion, useAnimate, type Transition } from "motion/react";
import { TrackMarker } from "../../motion/TrackMarker";
import { useTrack } from "../../motion/useTrack";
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
  readonly connection: string;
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
const ROW_HEIGHT = 50;
const HEADING_HEIGHT = 30;

const POP: Transition = { duration: 0.32, ease: [0.34, 1.56, 0.64, 1] };

function PopStar({ on }: { readonly on: boolean }) {
  const [scope, animate] = useAnimate<HTMLSpanElement>();
  const previous = useRef(on);
  useEffect(() => {
    if (previous.current === on) return;
    previous.current = on;
    if (scope.current) void animate(scope.current, { scale: on ? [1, 1.4, 1] : [1, 0.8, 1] }, POP);
  }, [on, animate, scope]);
  return (
    <span ref={scope} className="ed-picker__star-icon">
      <Star aria-hidden="true" />
    </span>
  );
}

function limitFor(tall: boolean): number {
  if (!tall) return ROW_LIMIT.regular;
  if (typeof window === "undefined") return ROW_LIMIT.tall;
  return Math.min(ROW_LIMIT.tall, Math.max(ROW_LIMIT.tallCompact, window.innerHeight - 360));
}

function offsetIn(list: HTMLElement, element: HTMLElement): number {
  return element.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop;
}

function isIncluded(model: PickerModel): boolean {
  return isSubscriptionHarness(model.harness?.id);
}

function isPriced(model: PickerModel): model is PickerModel & { readonly inputPerMillion: number; readonly outputPerMillion: number } {
  return model.inputPerMillion !== null && model.outputPerMillion !== null;
}

function markOf(model: PickerModel): BrandMark {
  return (model.harness ? HARNESS_MARKS[model.harness.id] : null) ?? PROVIDER_MARKS[model.provider];
}

function sourceMarkOf(model: PickerModel): BrandMark {
  if (model.harness) return markOf(model);
  if (model.company) return COMPANY_MARKS[model.company];
  const entry = model.entryId && model.entryId in PROVIDER_MARKS ? PROVIDER_MARKS[model.entryId as ProviderId] : null;
  return entry ?? markOf(model);
}

function groupModels(models: readonly PickerModel[]): readonly ModelGroup[] {
  const groups = new Map<string, PickerModel[]>();
  for (const model of models) {
    const key = model.entryId ?? `${model.owner}|${model.connection}`;
    const list = groups.get(key);
    if (list) list.push(model);
    else groups.set(key, [model]);
  }
  return [...groups]
    .map(([key, list], position) => ({ key, list, position, first: list[0] as PickerModel }))
    .sort((a, b) => ProviderCompanies.rank(a.first.company) - ProviderCompanies.rank(b.first.company) || a.position - b.position)
    .map(({ key, list, first }) => ({
      key,
      name: first.owner,
      connection: first.connection,
      mark: sourceMarkOf(first),
      included: list.every(isIncluded),
      models: list,
    }));
}

export function ModelPicker({ label, hideLabel = false, tall = false, models, value, onChange }: ModelPickerProps) {
  const runtime = useRuntime();
  const { t, format } = useI18n();
  const favorites = useFavoriteModels();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [keyboard, setKeyboard] = useState(false);
  const [view, setView] = useState<PickerView>(() => (models.some((model) => runtime.favorites.has(model.id)) ? "favorites" : "all"));
  const [current, setCurrent] = useState<string | null>(null);
  const [thumb, setThumb] = useState<Thumb | null>(null);
  const [limit, setLimit] = useState(() => limitFor(tall));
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
  const railRef = useRef<HTMLElement>(null);
  const pendingJump = useRef<string | null>(null);
  const selection = useTrack(listRef, '[role="option"][aria-selected="true"]', `${value}|${filtered.length}`, `${view}|${query}`);
  const railMarker = useTrack(railRef, '.ed-picker__jump[aria-current="true"], .ed-picker__jump[aria-pressed="true"]', `${view}|${current}`);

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

  useEffect(() => {
    const fit = () => setLimit(limitFor(tall));
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [tall]);

  const height = useMemo(() => {
    const rows = allGroups.length > 1 ? allGroups.flatMap((group) => [HEADING_HEIGHT, ...group.models.map(() => ROW_HEIGHT)]) : models.map(() => ROW_HEIGHT);
    let total = 0;
    for (const row of rows) {
      if (total + row > limit) break;
      total += row;
    }
    const content = rows.reduce((sum, row) => sum + row, 0);
    return Math.max(ROW_HEIGHT, content <= limit ? content : total);
  }, [allGroups, models, limit]);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list || placed.current) return;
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
    setKeyboard(true);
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

  const scrollToGroup = useCallback((key: string) => {
    const list = listRef.current;
    const group = [...(list?.querySelectorAll<HTMLElement>(".ed-picker__group") ?? [])].find((element) => element.dataset.key === key);
    if (list && group) list.scrollTop = offsetIn(list, group);
    setCurrent(key);
  }, []);

  useLayoutEffect(() => {
    const key = pendingJump.current;
    if (key === null || view !== "all") return;
    pendingJump.current = null;
    scrollToGroup(key);
  });

  const jump = (key: string) => {
    if (view !== "all" || query) {
      pendingJump.current = key;
      setView("all");
      setQuery("");
      setActiveIndex(0);
    } else {
      scrollToGroup(key);
    }
  };

  const price = (model: PickerModel) =>
    isIncluded(model)
      ? t("models.included")
      : isPriced(model)
        ? t("models.picker.price", { input: format.usd(model.inputPerMillion), output: format.usd(model.outputPerMillion) })
        : null;

  const option = (model: PickerModel, group?: ModelGroup) => {
    const index = filtered.indexOf(model);
    const selected = model.id === value;
    const favorite = favorites.includes(model.id);
    const meta = [
      model.recommended ? t("models.recommended") : null,
      grouped ? null : model.source,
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
          data-active={(keyboard && model === active) || undefined}
          data-index={index}
          className="ed-picker__option"
          onMouseEnter={() => {
            setActiveIndex(index);
            setKeyboard(false);
          }}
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
          <PopStar on={favorite} />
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
            onBlur={() => setKeyboard(false)}
          />
        </div>
        <div className="ed-picker__body">
          <nav ref={railRef} className="ed-picker__rail" aria-label={t("models.rail")}>
            {railMarker ? <TrackMarker className="ed-picker__marker" track={railMarker} base={40} /> : null}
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
                    aria-label={`${group.name}, ${group.connection}`}
                    title={`${group.name}\n${group.connection}`}
                    onClick={() => jump(group.key)}
                  >
                    <BrandIcon mark={group.mark} size={16} />
                  </button>
                ))
              : null}
          </nav>
          <div className="ed-picker__viewport" data-scroll={thumb ? "" : undefined}>
            <div
              ref={listRef}
              id={listId}
              role="listbox"
              aria-labelledby={labelId}
              className="ed-picker__list"
              style={{ height }}
              onScroll={measure}
            >
              {selection ? <TrackMarker key={`${view}|${query}`} className="ed-picker__selection" track={selection} base={ROW_HEIGHT} appear={0} appearFrom={0.4} /> : null}
              <motion.div key={view} className="ed-picker__content" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { duration: 0.18 } }}>
              {filtered.length === 0 ? (
                <p className="ed-picker__empty">{empty}</p>
              ) : grouped ? (
                groups.map((group, position) => (
                  <div key={group.key} role="group" aria-labelledby={`${listId}-group-${position}`} className="ed-picker__group" data-key={group.key}>
                    <p id={`${listId}-group-${position}`} className="ed-picker__heading" data-row="">
                      <span className="ed-picker__owner">{group.name}</span>
                      <span className="ed-picker__note">{group.connection}</span>
                    </p>
                    {group.models.map((model) => option(model, group))}
                  </div>
                ))
              ) : (
                <>
                  {view === "favorites" ? (
                    <p className="ed-picker__heading" data-row="">
                      {t("models.favorite.view")}
                    </p>
                  ) : null}
                  {filtered.map((model) => option(model))}
                </>
              )}
              </motion.div>
            </div>
            {thumb ? <span className="ed-picker__thumb" aria-hidden="true" style={{ height: thumb.height, transform: `translateY(${thumb.top}px)` }} /> : null}
          </div>
        </div>
      </div>
    </div>
  );
}
