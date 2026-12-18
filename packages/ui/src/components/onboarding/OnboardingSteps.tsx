import { Checkbox } from "../common/Checkbox";
import { isUsable, providerName } from "../../data/ProviderSource";
import { ChevronDown, TriangleAlert } from "lucide-react";
import { AnimatePresence, motion, type Variants } from "motion/react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { TrackMarker } from "../../motion/TrackMarker";
import { useTrack } from "../../motion/useTrack";
import { EASE_IN, EASE_OUT, rise } from "../../motion/presets";
import { importKind } from "../../data/importKinds";
import type { ImportReport, ImportSource } from "../../data/ServicesSource";
import type { PermissionMode } from "../../data/types";
import { useI18n, useProviders, useRuntime, useWorkspace } from "../../runtime/context";
import { Button } from "../common/Button";
import { LanguagePicker } from "../common/LanguagePicker";
import { ModelPicker } from "../models/ModelPicker";
import { catalogToPicker } from "../models/pickerModels";
import { ProviderGroups, ProvidersCheck } from "../settings/ProvidersSection";
import { ImportItems, REVEAL as ACCORDION } from "../settings/services/ImportItems";
import { Toggle } from "../settings/services/kit";
import { INTRO, useStepCommit, useStepDirection } from "./Onboarding";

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

const REVEAL = {
  initial: { opacity: 0, y: -6 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.24, ease: EASE_OUT } },
  exit: { opacity: 0, y: -6, transition: { duration: 0.14, ease: EASE_IN } },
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
  const current = main?.model.id ?? "";
  const [choice, setChoice] = useState<string | null>(null);
  const value = choice ?? (models.some((model) => model.id === current) ? current : (models[0]?.id ?? ""));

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
        <AnimatePresence initial={false}>
          {limited ? (
            <motion.div className="ed-form__row" {...REVEAL}>
              <label className="ed-field">
                <span className="ed-field__label">{t("onboarding.permissions.limitAmount")}</span>
                <input className="ed-input" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} />
              </label>
              <label className="ed-field">
                <span className="ed-field__label">{t("onboarding.permissions.limitPeriod")}</span>
                <select className="ed-select" value={period} onChange={(event) => setPeriod(event.target.value as (typeof PERIODS)[number])}>
                  {PERIODS.map((value) => (
                    <option key={value} value={value}>
                      {t(`onboarding.permissions.period.${value}`)}
                    </option>
                  ))}
                </select>
              </label>
            </motion.div>
          ) : null}
        </AnimatePresence>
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

export function ImportStep() {
  const runtime = useRuntime();
  const { t } = useI18n();
  const [previews, setPreviews] = useState<Readonly<Partial<Record<ImportSource, Preview>>>>({});
  const [chosen, setChosen] = useState<ReadonlySet<ImportSource> | null>(null);
  const [picks, setPicks] = useState<Readonly<Partial<Record<ImportSource, ReadonlySet<string>>>>>({});
  const [open, setOpen] = useState<ImportSource | null>(null);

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

  const found = (source: ImportSource) => {
    const preview = previews[source];
    return typeof preview === "object" && Object.values(preview.counts).some((count) => count > 0);
  };
  const selected = chosen ?? new Set(SOURCES.filter(found));

  useStepCommit(async () => {
    let imported = 0;
    for (const source of SOURCES) {
      if (!selected.has(source) || !found(source)) continue;
      const preview = previews[source];
      const items = typeof preview === "object" ? preview.items : [];
      const pick = picks[source];
      if (pick && pick.size === 0) continue;
      const report = await runtime.services.run((services) => services.runImport(source, null, items.length > 0 && pick ? [...pick] : undefined));
      if (!report) return false;
      imported += report.imported;
    }
    if (imported > 0) runtime.view.toast(t("services.imports.done", { count: imported }));
    return true;
  });

  const toggle = (source: ImportSource, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(source);
    else next.delete(source);
    setChosen(next);
  };

  return (
    <StepContent>
      <ul className="ed-rows ed-onboarding__sources">
        {SOURCES.map((source) => {
          const preview = previews[source];
          const counts = typeof preview === "object" ? Object.entries(preview.counts).filter(([, count]) => count > 0) : [];
          const summary =
            preview === "loading" || preview === undefined
              ? t("services.loading")
              : counts.length === 0
                ? t("onboarding.import.nothing")
                : counts.map(([kind, count]) => t(`services.imports.kind.${importKind(kind)}`, { count }));
          const choosable = typeof preview === "object" && preview.items.length > 0 && selected.has(source);
          const expanded = choosable && open === source;
          return (
            <motion.li key={source} className="ed-onboarding__source" data-muted={counts.length === 0 || undefined} data-open={expanded || undefined} variants={rise}>
              <div className="ed-onboarding__source-head">
                <label className="ed-check">
                  <Checkbox
                    checked={selected.has(source) && counts.length > 0}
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
                  <motion.div key="items" id={`ed-import-${source}`} className="ed-onboarding__items" {...ACCORDION}>
                    <ImportItems
                      items={preview.items}
                      selected={picks[source] ?? new Set(preview.items.map((item) => item.id))}
                      onChange={(next) => setPicks((current) => ({ ...current, [source]: next }))}
                    />
                  </motion.div>
                ) : null}
              </AnimatePresence>
            </motion.li>
          );
        })}
      </ul>
    </StepContent>
  );
}

export function PrivacyStep() {
  const runtime = useRuntime();
  const { t } = useI18n();
  const [enabled, setEnabled] = useState<boolean | null>(null);

  useEffect(() => {
    let live = true;
    void runtime.services.quiet((services) => services.telemetry()).then((status) => {
      if (live) setEnabled(status?.enabled ?? true);
    });
    return () => {
      live = false;
    };
  }, [runtime]);

  useStepCommit(async () => {
    if (enabled === null) return true;
    const status = await runtime.services.quiet((services) => services.telemetry());
    if (status && status.enabled === enabled) return true;
    return runtime.services.attempt((services) => services.setTelemetry(enabled));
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
