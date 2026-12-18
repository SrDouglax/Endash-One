import { AnimatePresence, motion } from "motion/react";
import type { ProviderEntry } from "../../data/ProviderSource";
import { ProviderCompanies } from "../../data/providerCompanies";
import { planWindowLabel } from "../../data/planWindows";
import type { ProviderUsage, UsageWindow } from "../../data/types";
import { BrandIcon } from "../../icons/BrandIcon";
import { EASE_OUT } from "../../motion/presets";
import { useI18n, useProviders, useWorkspace } from "../../runtime/context";
import { markFor } from "../settings/ProvidersSection";

function busiest(windows: readonly UsageWindow[]): UsageWindow | null {
  let top: UsageWindow | null = null;
  for (const window of windows) {
    const share = window.percent / (window.limit ?? 100);
    if (!top || share > top.percent / (top.limit ?? 100)) top = window;
  }
  return top;
}

export function UsageFigures() {
  const { t, text, format } = useI18n();
  const usage = useWorkspace((state) => state.usage);
  const entries = useProviders((state) => state.providers);
  const named = (provider: string): { readonly name: string; readonly entry: ProviderEntry | undefined } => {
    const entry = entries.find((candidate) => candidate.id === provider);
    return { name: entry ? `${ProviderCompanies.owner(entry, text)}\n${text(ProviderCompanies.connection(entry))}` : provider, entry };
  };
  const windowLine = (window: UsageWindow) =>
    [
      t("usage.window", { window: planWindowLabel(window), percent: format.points(window.percent) }),
      window.resetAt ? t("usage.resets", { time: format.relativeTime(window.resetAt) }) : null,
      window.limit !== null ? t("usage.limitAt", { percent: format.points(window.limit) }) : null,
    ]
      .filter(Boolean)
      .join(", ");
  const plans = usage.providers.filter((entry) => entry.kind === "plan" && entry.windows.length > 0);
  const api = usage.providers.filter((entry): entry is ProviderUsage & { readonly day: number } => entry.kind === "api" && entry.day !== null);
  const today = api.reduce((sum, entry) => sum + entry.day, 0);
  const month = usage.providers.reduce((sum, entry) => sum + (entry.kind === "api" ? (entry.month ?? 0) : 0), 0);
  const estimated = api.some((entry) => entry.estimated);
  const moneyHigh = usage.usdDay !== null && today >= usage.usdDay * 0.8;

  return (
    <ul className="ed-usage" aria-label={t("usage.label")} data-paused={usage.paused || undefined}>
      {plans.map((plan) => {
        const window = busiest(plan.windows);
        if (!window) return null;
        const ordered = [window, ...plan.windows.filter((item) => item !== window)];
        const { name, entry } = named(plan.provider);
        const mark = entry ? markFor(entry) : null;
        const high = window.percent >= (window.limit ?? 100) * 0.8;
        return (
          <li key={plan.provider} className="ed-usage__item" data-high={high || undefined} title={[name, ...ordered.map(windowLine)].join("\n")}>
            {mark ? <BrandIcon mark={mark} size={14} /> : <span className="ed-usage__name">{entry ? ProviderCompanies.owner(entry, text) : name}</span>}
            <span className="ed-visually-hidden">{[name.replace("\n", ", "), ...ordered.map(windowLine)].join(". ")}</span>
            <span className="ed-usage__value" aria-hidden="true">
              <Rolling value={format.points(window.percent)} />
            </span>
            {window.resetAt ? (
              <span className="ed-usage__reset" aria-hidden="true">
                {format.relativeTime(window.resetAt)}
              </span>
            ) : null}
          </li>
        );
      })}
      {api.length > 0 ? (
        <li
          className="ed-usage__item"
          data-high={moneyHigh || undefined}
          title={[t("usage.moneyToday", { amount: format.money(today) }), t("usage.moneyMonth", { amount: format.money(month) }), estimated ? t("spend.estimated") : null].filter(Boolean).join(", ")}
        >
          <span className="ed-visually-hidden">{t("usage.moneyToday", { amount: format.money(today) })}</span>
          <span className="ed-usage__value" aria-hidden="true">
            <Rolling value={format.money(today)} />
          </span>
          <span className="ed-usage__reset" aria-hidden="true">
            {t("usage.today")}
          </span>
        </li>
      ) : null}
    </ul>
  );
}

function Rolling({ value }: { readonly value: string }) {
  return (
    <span className="ed-rolling">
      <AnimatePresence initial={false}>
        <motion.span
          key={value}
          className="ed-rolling__value"
          initial={{ opacity: 0, y: "100%" }}
          animate={{ opacity: 1, y: "0%", transition: { duration: 0.24, ease: EASE_OUT } }}
          exit={{ opacity: 0, y: "-100%", transition: { duration: 0.16, ease: EASE_OUT } }}
        >
          {value}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}
