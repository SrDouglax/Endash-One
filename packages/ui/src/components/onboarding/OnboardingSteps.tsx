import { Checkbox } from "../common/Checkbox";
import { isUsable, providerName } from "../../data/ProviderSource";
import { ChevronDown, TriangleAlert } from "lucide-react";
import { AnimatePresence, motion, type Variants } from "motion/react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { TrackMarker } from "../../motion/TrackMarker";
import { useTrack } from "../../motion/useTrack";
import { EASE_OUT, rise } from "../../motion/presets";
import { importKind } from "../../data/importKinds";
import type { ImportReport, ImportSource } from "../../data/ServicesSource";
import type { PermissionMode } from "../../data/types";
import { useI18n, useProviders, useRuntime, useWorkspace } from "../../runtime/context";
import { LanguagePicker } from "../common/LanguagePicker";
import { ModelPicker } from "../models/ModelPicker";
import { catalogToPicker, matchPickerModel } from "../models/pickerModels";
import { ProviderGroups, ProvidersCheck } from "../settings/ProvidersSection";
import { ImportItems } from "../settings/services/ImportItems";
import { ImportProgressLine } from "../settings/services/ImportProgressLine";
import { ImportPick } from "../../data/ImportPick";
import { Collapse, useCollapse } from "../../motion/Collapse";
import { Toggle } from "../settings/services/kit";
import { INTRO, useStepCommit, useStepDirection } from "./Onboarding";
import { Select } from "../common/Select";

const PERIODS = ["day", "month"] as const;
const MODES: readonly PermissionMode[] = ["askEverything", "readFreely", "freeInFolder", "fullAccess"];
const SOURCES: readonly ImportSource[] = ["claude", "codex", "t3"];

const CONTENT: Variants = {
  hidden: { opacity: 0, y: 12 },
  shown: (sign: number) => ({
    opacity: 1,
    y: 0,
    transition: { duration: 0.34, ease: EASE_OUT, staggerChildren: 0.05, delayChildren: 0.06, delay: sign === 0 ? INTRO.content : 0 },
  }),
};

function StepContent({ children }: { readonly children: ReactNode }) {
  return (
    <motion.div className="ed-onboarding__content" custom={useStepDirection()} variants={CONTENT}>
      {children}
    </motion.div>
  );
}

function useMainAgent() {
  return useWorkspace((state) => (state.mainAgentId ? (state.agents[state.mainAgentId] ?? null) : null));
}

export function WelcomeStep() {
  const runtime = useRuntime();
  const { t, preference } = useI18n();
  return (
    <StepContent>
      <LanguagePicker label={t("topBar.language")} value={preference} onChange={(value) => runtime.i18n.setPreference(value)} />
    </StepContent>
  );
}

export function ProvidersStep() {
  return (
    <StepContent>
      <motion.div variants={rise}>
        <ProvidersCheck />
      </motion.div>
      <motion.div variants={rise}>
        <ProviderGroups headingLevel={3} />
      </motion.div>
    </StepContent>
  );
}

export function ModelStep() {
  const runtime = useRuntime();
  const { t, text } = useI18n();
  const main = useMainAgent();
  const providers = useProviders((state) => state.providers);
  const catalog = useProviders((state) => state.models);
  const models = useMemo(() => {
    const ready = new Map(providers.filter((entry) => isUsable(entry.health)).map((entry) => [entry.id, providerName(entry, text)]));
    return catalog.filter((model) => ready.has(model.entryId)).map((model) => catalogToPicker(model, ready.get(model.entryId) ?? model.entryId));
  }, [providers, catalog, text]);
  const current = (main ? matchPickerModel(models, main)?.id : undefined) ?? "";
  const [choice, setChoice] = useState<string | null>(null);
  const value = choice ?? (current || (models[0]?.id ?? ""));

  useStepCommit(async () => {
    if (!main || !value || value === current) return true;
    return runtime.services.attempt((source) => source.setAgentModel(main.id, value));
  });

  if (models.length === 0) return <p className="ed-callout">{t("onboarding.model.none")}</p>;
  return (
    <StepContent>
      <ModelPicker label={t("onboarding.model.label", { name: main?.name ?? t("agentLabel.main") })} hideLabel tall models={models} value={value} onChange={setChoice} />
    </StepContent>
  );
}

export function PermissionsStep() {
  const runtime = useRuntime();
  const { t } = useI18n();
  const main = useMainAgent();
  const current = main?.permissionMode ?? "readFreely";
  const [mode, setMode] = useState<PermissionMode>(current);
  const [limited, setLimited] = useState(false);
  const [amount, setAmount] = useState("5");
  const modesRef = useRef<HTMLDivElement>(null);
  const selection = useTrack(modesRef, `[data-mode="${mode}"]`, mode);
  const [period, setPeriod] = useState<(typeof PERIODS)[number]>("day");

  useStepCommit(async () => {
    if (main && mode !== current) {
      const ok = await runtime.services.attempt((source) => source.setAgentMode(main.id, mode));
      if (!ok) return false;
    }
    if (!limited) return true;
    const usd = Number(amount.replace(",", "."));
    if (!Number.isFinite(usd) || usd <= 0) return true;
    return runtime.services.attempt((source) => source.configureUsage(period === "day" ? { usdDay: usd, usdMonth: null } : { usdDay: null, usdMonth: usd }));
  });

  return (
    <StepContent>
      <fieldset className="ed-onboarding__fieldset">
        <legend className="ed-visually-hidden">{t("permission.title")}</legend>
        <div ref={modesRef} className="ed-modes">
          {selection ? (
            <TrackMarker className="ed-mode__selection" data-risk={mode === "fullAccess" || undefined} track={selection} base={100} duration={320} appear={200} />
          ) : null}
          {MODES.map((value) => (
            <motion.label key={value} className="ed-mode" data-mode={value} data-risk={value === "fullAccess" || undefined} variants={rise}>
              <input type="radio" name="ed-onboarding-mode" checked={mode === value} onChange={() => setMode(value)} />
              <span className="ed-mode__text">
                <span className="ed-mode__label">
                  {t(`permission.mode.${value}`)}
                  {value === "readFreely" ? <span className="ed-mode__note">{t("onboarding.permissions.recommended")}</span> : null}
                </span>
                <span className="ed-mode__detail">{value === "fullAccess" ? t("onboarding.permissions.fullDetail") : t(`permission.detail.${value}`)}</span>
                {value === "fullAccess" ? (
                  <span className="ed-mode__risk">
                    <TriangleAlert aria-hidden="true" />
                    {t("onboarding.permissions.fullRisk")}
                  </span>
                ) : null}
              </span>
            </motion.label>
          ))}
        </div>
      </fieldset>
      <motion.div className="ed-onboarding__limit" variants={rise}>
        <Toggle
          checked={limited}
          label={t("onboarding.permissions.limitToggle")}
          detail={t("onboarding.permissions.limitDetail")}
          onChange={setLimited}
        />
        <Collapse open={limited} gap={12} reveal>
          <div className="ed-form__row ed-onboarding__spend">
              <label className="ed-field">
                <span className="ed-field__label">{t("onboarding.permissions.limitAmount")}</span>
                <input className="ed-input" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} />
              </label>
              <label className="ed-field">
                <span className="ed-field__label">{t("onboarding.permissions.limitPeriod")}</span>
                <Select value={period} options={PERIODS.map((value) => ({ value, label: t(`onboarding.permissions.period.${value}`) }))} onChange={setPeriod} />
              </label>
          </div>
        </Collapse>
      </motion.div>
    </StepContent>
  );
}

type Preview = ImportReport | "loading" | "none";

const previews = new WeakMap<object, Map<ImportSource, Promise<ImportReport | null>>>();

function previewOnce(runtime: ReturnType<typeof useRuntime>, source: ImportSource): Promise<ImportReport | null> {
  const cache = previews.get(runtime) ?? new Map<ImportSource, Promise<ImportReport | null>>();
  previews.set(runtime, cache);
  const known = cache.get(source);
  if (known) return known;
  const pending = runtime.services.quiet((services) => services.previewImport(source, null));
  cache.set(source, pending);
  void pending.then((report) => {
    if (!report) cache.delete(source);
  });
  return pending;
}

function pickedTotal(report: ImportReport, pick: ImportPick): number {
  const whole = [...pick.kinds].reduce((sum, kind) => sum + (report.counts[kind] ?? 0), 0);
  return whole + pick.ids.size;
}

export function ImportStep() {
  const runtime = useRuntime();
  const { t } = useI18n();
  const collapse = useCollapse();
  const [previews, setPreviews] = useState<Readonly<Partial<Record<ImportSource, Preview>>>>({});
  const [chosen, setChosen] = useState<ReadonlySet<ImportSource> | null>(null);
  const [picks, setPicks] = useState<Readonly<Partial<Record<ImportSource, ImportPick>>>>({});
  const [paging, setPaging] = useState<ReadonlySet<ImportSource>>(new Set());
  const [open, setOpen] = useState<ImportSource | null>(null);
  const cancelled = useRef(false);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    let live = true;
    for (const source of SOURCES) {
      setPreviews((current) => ({ ...current, [source]: "loading" }));
      void previewOnce(runtime, source).then((report) => {
        if (live) setPreviews((current) => ({ ...current, [source]: report ?? "none" }));
      });
    }
    return () => {
      live = false;
    };
  }, [runtime]);

  useEffect(() => {
    const source = runtime.services.source;
    if (!source) return;
    return source.watchImports((progress) => {
      if (progress.action === "run" && progress.phase === "cancelled") {
        cancelled.current = true;
        runtime.view.toast(t("services.imports.cancelled", { count: progress.imported }));
      }
    });
  }, [runtime, t]);

  const found = (source: ImportSource) => {
    const preview = previews[source];
    return typeof preview === "object" && Object.values(preview.counts).some((count) => count > 0);
  };
  const selected = chosen ?? new Set(SOURCES.filter(found));
  const pickOf = (report: ImportReport) => picks[report.source] ?? ImportPick.everything(report.counts);

  const loadMore = async (report: ImportReport) => {
    if (report.nextOffset === null || paging.has(report.source)) return;
    setPaging((current) => new Set(current).add(report.source));
    const page = await runtime.services.quiet((services) => services.previewImport(report.source, null, report.nextOffset ?? 0));
    setPaging((current) => {
      const next = new Set(current);
      next.delete(report.source);
      return next;
    });
    if (!page) return;
    setPreviews((current) => {
      const known = current[report.source];
      if (typeof known !== "object") return current;
      return { ...current, [report.source]: { ...known, items: [...known.items, ...page.items], nextOffset: page.nextOffset } };
    });
  };

  const total = SOURCES.reduce((sum, source) => {
    const preview = previews[source];
    return typeof preview === "object" && selected.has(source) ? sum + pickedTotal(preview, pickOf(preview)) : sum;
  }, 0);

  useStepCommit(async () => {
    cancelled.current = false;
    setOpen(null);
    setRunning(true);
    try {
      return await importAll();
    } finally {
      setRunning(false);
    }
  });

  const importAll = async () => {
    let imported = 0;
    for (const source of SOURCES) {
      if (!selected.has(source) || !found(source)) continue;
      const preview = previews[source];
      if (typeof preview !== "object") continue;
      const pick = pickOf(preview);
      if (pick.isEmpty()) continue;
      const report = await runtime.services.run((services) => services.runImport(source, null, pick.request(preview.counts)));
      if (cancelled.current) return false;
      if (!report) return false;
      imported += report.imported;
    }
    if (imported > 0) runtime.view.toast(t("services.imports.done", { count: imported }));
    return true;
  };

  const toggle = (source: ImportSource, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(source);
    else next.delete(source);
    setChosen(next);
    if (on) {
      setPicks((current) => {
        const rest = { ...current };
        delete rest[source];
        return rest;
      });
    }
  };

  return (
    <StepContent>
      <div className="ed-onboarding__run">
        <ul className="ed-rows ed-onboarding__sources" data-locked={running || undefined} inert={running}>
          {SOURCES.map((source) => {
            const preview = previews[source];
            const counts = typeof preview === "object" ? Object.entries(preview.counts).filter(([, count]) => count > 0) : [];
            const pick = typeof preview === "object" ? pickOf(preview) : null;
            const on = selected.has(source) && counts.length > 0;
            const full = counts.reduce((sum, [, count]) => sum + count, 0);
            const picked = typeof preview === "object" && pick ? pickedTotal(preview, pick) : 0;
            const summary =
              preview === "loading" || preview === undefined
                ? t("services.loading")
                : counts.length === 0
                  ? t("onboarding.import.nothing")
                  : counts.map(([kind, count]) => {
                      const label = t(`services.imports.kind.${importKind(kind)}`, { count });
                      const part = on && pick && typeof preview === "object" ? pick.chosen(kind, preview.items.filter((item) => item.kind === kind), count) : count;
                      return part < count ? t("services.imports.partOf", { count: part, kind: label }) : label;
                    });
            const choosable = typeof preview === "object" && preview.totalItems > 0 && selected.has(source);
            const expanded = choosable && open === source;
            return (
              <motion.li key={source} className="ed-onboarding__source" data-muted={counts.length === 0 || undefined} data-open={expanded || undefined} variants={rise}>
                <div className="ed-onboarding__source-head">
                  <label className="ed-check">
                    <Checkbox
                      checked={on && picked >= full}
                      indeterminate={on && picked > 0 && picked < full}
                      disabled={counts.length === 0}
                      onChange={(event) => toggle(source, event.target.checked)}
                    />
                    <span className="ed-row__main">
                      <span className="ed-row__title">{t(`services.imports.from.${source}`)}</span>
                      <span className="ed-row__meta ed-onboarding__counts">
                        {typeof summary === "string" ? summary : summary.map((item) => <span key={item}>{item}</span>)}
                      </span>
                    </span>
                  </label>
                  {choosable ? (
                    <button
                      type="button"
                      className="ed-onboarding__choose"
                      aria-expanded={expanded}
                      aria-controls={`ed-import-${source}`}
                      onClick={() => setOpen(expanded ? null : source)}
                    >
                      {expanded ? t("onboarding.import.hide") : t("onboarding.import.choose")}
                      <ChevronDown className="ed-onboarding__choose-icon" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
                <AnimatePresence initial={false}>
                  {choosable && expanded ? (
                    <motion.div key="items" id={`ed-import-${source}`} className="ed-onboarding__items" {...collapse}>
                      <ImportItems
                        items={preview.items}
                        counts={preview.counts}
                        pick={pickOf(preview)}
                        onChange={(next) => setPicks((current) => ({ ...current, [source]: next }))}
                        more={preview.nextOffset === null ? null : { loading: paging.has(source), load: () => void loadMore(preview) }}
                      />
                    </motion.div>
                  ) : null}
                </AnimatePresence>
              </motion.li>
            );
          })}
        </ul>
        <ImportProgressLine total={total} running={running} />
      </div>
    </StepContent>
  );
}

export function PrivacyStep() {
  const runtime = useRuntime();
  const { t } = useI18n();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const stored = useRef<boolean | null>(null);

  useEffect(() => {
    let live = true;
    void runtime.services.quiet((services) => services.telemetry()).then((status) => {
      stored.current = status?.enabled ?? null;
      if (live) setEnabled(status?.enabled ?? true);
    });
    return () => {
      live = false;
    };
  }, [runtime]);

  useStepCommit(async () => {
    if (enabled === null || enabled === stored.current) return true;
    const saved = await runtime.services.attempt((services) => services.setTelemetry(enabled));
    if (saved) stored.current = enabled;
    return saved;
  });

  return (
    <StepContent>
      <Toggle
        checked={enabled ?? true}
        disabled={enabled === null}
        label={t("onboarding.privacy.share")}
        state={(enabled ?? true) ? t("onboarding.privacy.on") : t("onboarding.privacy.off")}
        detail={
          <>
            <span className="ed-onboarding__line">{t("onboarding.privacy.contains")}</span>
            <span className="ed-onboarding__line">{t("onboarding.privacy.never")}</span>
          </>
        }
        onChange={setEnabled}
      />
      <motion.p className="ed-onboarding__note" variants={rise}>
        {t("onboarding.privacy.reports")}
      </motion.p>
    </StepContent>
  );
}
