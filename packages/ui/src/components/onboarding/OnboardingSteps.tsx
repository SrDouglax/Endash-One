import { RefreshCw, TriangleAlert } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { importKind } from "../../data/importKinds";
import type { ImportReport, ImportSource } from "../../data/ServicesSource";
import type { CreditWindow, PermissionMode } from "../../data/types";
import { SUPPORTED_LOCALES, type LocaleCode } from "../../i18n/locales";
import { useI18n, useProviders, useRuntime, useWorkspace } from "../../runtime/context";
import { Button } from "../common/Button";
import { ModelPicker } from "../models/ModelPicker";
import { catalogToPicker } from "../models/pickerModels";
import { ProviderGroups } from "../settings/ProvidersSection";
import { ImportItems } from "../settings/services/ImportItems";
import { Toggle } from "../settings/services/kit";
import { useStepCommit } from "./Onboarding";

const WINDOWS: readonly CreditWindow[] = ["day", "month", "sinceStart"];
const MODES: readonly PermissionMode[] = ["askEverything", "readFreely", "freeInFolder", "fullAccess"];
const SOURCES: readonly ImportSource[] = ["claude", "codex", "t3"];

function useMainAgent() {
  return useWorkspace((state) => (state.mainAgentId ? (state.agents[state.mainAgentId] ?? null) : null));
}

export function WelcomeStep() {
  const runtime = useRuntime();
  const { t, preference } = useI18n();
  const choices: readonly { readonly value: LocaleCode | "system"; readonly label: string; readonly lang?: string }[] = [
    { value: "system", label: t("topBar.languageSystem") },
    ...SUPPORTED_LOCALES.map((locale) => ({ value: locale.code, label: locale.nativeName, lang: locale.code })),
  ];
  return (
    <div className="ed-onboarding__content">
      <fieldset className="ed-onboarding__fieldset">
        <legend className="ed-field__label">{t("topBar.language")}</legend>
        <div className="ed-choices">
          {choices.map((choice) => (
            <label key={choice.value} className="ed-choice" lang={choice.lang}>
              <input
                type="radio"
                name="ed-onboarding-language"
                checked={preference === choice.value}
                onChange={() => runtime.i18n.setPreference(choice.value)}
              />
              <span className="ed-choice__label">{choice.label}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );
}

export function ProvidersStep() {
  const runtime = useRuntime();
  const { t } = useI18n();
  const checking = useProviders((state) => state.providers.some((entry) => entry.operation === "detecting"));
  return (
    <div className="ed-onboarding__content">
      <div className="ed-form__actions ed-form__actions--start">
        <Button size="sm" icon={RefreshCw} busy={checking} onClick={() => void runtime.providers.detect()}>
          {t("providers.action.refreshAll")}
        </Button>
      </div>
      <ProviderGroups headingLevel={3} />
    </div>
  );
}

export function ModelStep() {
  const runtime = useRuntime();
  const { t } = useI18n();
  const main = useMainAgent();
  const providers = useProviders((state) => state.providers);
  const catalog = useProviders((state) => state.models);
  const models = useMemo(() => {
    const ready = new Map(providers.filter((entry) => entry.health === "ready").map((entry) => [entry.id, entry.name]));
    return catalog.filter((model) => ready.has(model.entryId)).map((model) => catalogToPicker(model, ready.get(model.entryId) ?? model.entryId));
  }, [providers, catalog]);
  const current = main?.model.id ?? "";
  const [choice, setChoice] = useState<string | null>(null);
  const value = choice ?? (models.some((model) => model.id === current) ? current : (models[0]?.id ?? ""));

  useStepCommit(async () => {
    if (!main || !value || value === current) return true;
    return runtime.services.attempt((source) => source.setAgentModel(main.id, value));
  });

  if (models.length === 0) return <p className="ed-callout">{t("onboarding.model.none")}</p>;
  return (
    <div className="ed-onboarding__content">
      <ModelPicker label={t("onboarding.model.label", { name: main?.name ?? t("agentLabel.main") })} models={models} value={value} onChange={setChoice} />
    </div>
  );
}

export function PermissionsStep() {
  const runtime = useRuntime();
  const { t, text } = useI18n();
  const main = useMainAgent();
  const current = main?.permissionMode ?? "readFreely";
  const [mode, setMode] = useState<PermissionMode>(current);
  const [limited, setLimited] = useState(false);
  const [credits, setCredits] = useState(1000);
  const [period, setPeriod] = useState<CreditWindow>("day");

  useStepCommit(async () => {
    if (main && mode !== current) {
      const ok = await runtime.services.attempt((source) => source.setAgentMode(main.id, mode));
      if (!ok) return false;
    }
    if (!limited) return true;
    return runtime.services.attempt((source) => source.setCreditLimit({ credits, window: period }));
  });

  return (
    <div className="ed-onboarding__content">
      <fieldset className="ed-onboarding__fieldset">
        <legend className="ed-visually-hidden">{t("permission.title")}</legend>
        <div className="ed-modes">
          {MODES.map((value) => (
            <label key={value} className="ed-mode" data-risk={value === "fullAccess" || undefined}>
              <input type="radio" name="ed-onboarding-mode" checked={mode === value} onChange={() => setMode(value)} />
              <span className="ed-mode__text">
                <span className="ed-mode__label">
                  {t(`permission.mode.${value}`)}
                  {value === "readFreely" ? <span className="ed-tag">{t("onboarding.permissions.recommended")}</span> : null}
                </span>
                <span className="ed-mode__detail">{t(`permission.detail.${value}`)}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {mode === "fullAccess" ? (
        <p className="ed-callout ed-callout--danger" role="alert">
          <TriangleAlert aria-hidden="true" />
          {text({ key: "backend.permissions.fullWarning" })}
        </p>
      ) : null}
      <div className="ed-onboarding__limit">
        <Toggle
          checked={limited}
          label={t("onboarding.permissions.limitToggle")}
          detail={t("onboarding.permissions.limitDetail")}
          onChange={setLimited}
        />
        {limited ? (
          <div className="ed-form__row">
            <label className="ed-field">
              <span className="ed-field__label">{t("services.core.limitAmount")}</span>
              <input
                className="ed-input"
                type="number"
                min={1}
                step={1}
                value={credits}
                onChange={(event) => setCredits(Math.max(1, Math.round(Number(event.target.value)) || 1))}
              />
            </label>
            <label className="ed-field">
              <span className="ed-field__label">{t("services.core.limitWindow")}</span>
              <select className="ed-select" value={period} onChange={(event) => setPeriod(event.target.value as CreditWindow)}>
                {WINDOWS.map((value) => (
                  <option key={value} value={value}>
                    {t(`services.core.window.${value}`)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        ) : null}
      </div>
    </div>
  );
}

type Preview = ImportReport | "loading" | "none";

export function ImportStep() {
  const runtime = useRuntime();
  const { t } = useI18n();
  const [previews, setPreviews] = useState<Readonly<Partial<Record<ImportSource, Preview>>>>({});
  const [chosen, setChosen] = useState<ReadonlySet<ImportSource> | null>(null);
  const [picks, setPicks] = useState<Readonly<Partial<Record<ImportSource, ReadonlySet<string>>>>>({});

  useEffect(() => {
    let live = true;
    for (const source of SOURCES) {
      setPreviews((current) => ({ ...current, [source]: "loading" }));
      void runtime.services.quiet((services) => services.previewImport(source, null)).then((report) => {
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
    <div className="ed-onboarding__content">
      <ul className="ed-rows">
        {SOURCES.map((source) => {
          const preview = previews[source];
          const counts = typeof preview === "object" ? Object.entries(preview.counts).filter(([, count]) => count > 0) : [];
          const summary =
            preview === "loading" || preview === undefined
              ? t("services.loading")
              : counts.length === 0
                ? t("onboarding.import.nothing")
                : counts.map(([kind, count]) => t(`services.imports.kind.${importKind(kind)}`, { count })).join(" · ");
          return (
            <li key={source} className="ed-row" data-muted={counts.length === 0 || undefined}>
              <label className="ed-check">
                <input
                  type="checkbox"
                  checked={selected.has(source) && counts.length > 0}
                  disabled={counts.length === 0}
                  onChange={(event) => toggle(source, event.target.checked)}
                />
                <span className="ed-row__main">
                  <span className="ed-row__title">{t(`services.imports.from.${source}`)}</span>
                  <span className="ed-row__meta">{summary}</span>
                </span>
              </label>
              {typeof preview === "object" && preview.items.length > 0 && selected.has(source) ? (
                <details className="ed-onboarding__choose">
                  <summary>{t("onboarding.import.choose")}</summary>
                  <ImportItems
                    items={preview.items}
                    selected={picks[source] ?? new Set(preview.items.map((item) => item.id))}
                    onChange={(next) => setPicks((current) => ({ ...current, [source]: next }))}
                  />
                </details>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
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
    <div className="ed-onboarding__content">
      <Toggle
        checked={enabled ?? true}
        disabled={enabled === null}
        label={t("services.privacy.share")}
        detail={t("services.privacy.telemetryDetail")}
        onChange={setEnabled}
      />
    </div>
  );
}
