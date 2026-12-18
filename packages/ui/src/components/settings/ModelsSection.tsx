import { ProviderCompanies } from "../../data/providerCompanies";
import { RefreshCw, Search } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { BrandIcon } from "../../icons/BrandIcon";
import { HARNESS_MARKS, PROVIDER_MARKS } from "../../icons/brandMarks";
import { useI18n, useProviders, useRuntime } from "../../runtime/context";
import { Button } from "../common/Button";
import { catalogToPicker, matchesQuery } from "../models/pickerModels";
import { isSubscriptionHarness } from "../../data/subscriptionHarness";
import { Select } from "../common/Select";
import { ModelCapabilities } from "../models/ModelCapabilities";
import { companyName } from "./ProvidersSection";

export function ModelsSection() {
  const runtime = useRuntime();
  const { t, text, format } = useI18n();
  const catalog = useProviders((state) => state.models);
  const providers = useProviders((state) => state.providers);
  const refreshing = useProviders((state) => state.catalogRefreshing);
  const refreshedAt = useProviders((state) => state.catalogRefreshedAt);
  const [query, setQuery] = useState("");
  const [entryId, setEntryId] = useState("all");
  const searchId = useId();
  const filterId = useId();
  const countId = useId();

  const entries = useMemo(() => new Map(providers.map((entry) => [entry.id, entry])), [providers]);
  const sources = useMemo(
    () => ProviderCompanies.group(providers.filter((entry) => catalog.some((model) => model.entryId === entry.id))),
    [providers, catalog],
  );
  const filterOptions = useMemo(
    () => [
      { value: "all", label: t("models.allProviders") },
      ...sources.flatMap((group) => {
        const owner = companyName(group, text);
        return group.entries.map((entry) => ({ value: entry.id, label: text(ProviderCompanies.connection(entry)), group: owner }));
      }),
    ],
    [sources, t, text],
  );
  const order = useMemo(
    () => new Map(ProviderCompanies.group(providers).flatMap((group) => group.entries).map((entry, index) => [entry.id, index])),
    [providers],
  );
  const rows = useMemo(
    () =>
      catalog
        .filter((model) => entryId === "all" || model.entryId === entryId)
        .map((model, index) => ({ model, index }))
        .sort((a, b) => (order.get(a.model.entryId) ?? order.size) - (order.get(b.model.entryId) ?? order.size) || a.index - b.index)
        .map(({ model }) => model)
        .map((model) => catalogToPicker(model, entries.get(model.entryId), text))
        .filter((model) => matchesQuery(model, query)),
    [catalog, entryId, entries, order, text, query],
  );

  const price = (value: number | null, included: boolean) =>
    value === null ? (included ? t("models.included") : t("models.unknown")) : format.usd(value);

  return (
    <section className="ed-settings__section ed-models" aria-labelledby="ed-models-title">
      <header className="ed-settings__head">
        <h3 id="ed-models-title" className="ed-settings__title">
          {t("models.title")}
        </h3>
        <div className="ed-settings__head-side">
          {refreshedAt ? (
            <span className="ed-settings__note" title={format.absoluteTime(refreshedAt)}>
              {refreshing ? t("models.refreshing") : t("models.updated", { time: format.relativeTime(refreshedAt) })}
            </span>
          ) : null}
          <Button size="sm" icon={RefreshCw} busy={refreshing} onClick={() => void runtime.providers.refreshCatalog()}>
            {t("models.refresh")}
          </Button>
        </div>
      </header>
      <div className="ed-models__filters">
        <div className="ed-models__search">
          <Search aria-hidden="true" />
          <label htmlFor={searchId} className="ed-visually-hidden">
            {t("models.search")}
          </label>
          <input
            id={searchId}
            type="search"
            className="ed-input"
            value={query}
            placeholder={t("models.searchPlaceholder")}
            aria-describedby={countId}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <label htmlFor={filterId} className="ed-visually-hidden">
          {t("models.provider")}
        </label>
        <Select
          id={filterId}
          className="ed-models__provider"
          value={entryId}
          options={filterOptions}
          onChange={setEntryId}
        />
        <span id={countId} className="ed-settings__note ed-models__count" role="status">
          {t("models.count", { count: rows.length })}
        </span>
      </div>
      {catalog.length === 0 ? (
        <p className="ed-settings__empty">{t("models.emptyAll")}</p>
      ) : rows.length === 0 ? (
        <p className="ed-settings__empty">{t("models.empty")}</p>
      ) : (
        <div className="ed-models__table-wrap">
          <table className="ed-models__table">
            <colgroup>
              <col className="ed-models__col-name" />
              <col className="ed-models__col-context" />
              <col className="ed-models__col-caps" />
              <col className="ed-models__col-price" />
              <col className="ed-models__col-price" />
            </colgroup>
            <thead>
              <tr>
                <th scope="col">{t("models.column.name")}</th>
                <th scope="col" className="ed-num">
                  {t("models.column.context")}
                </th>
                <th scope="col">{t("models.column.capabilities")}</th>
                <th scope="col" className="ed-num" aria-label={t("models.column.input")}>
                  <span className="ed-models__head">{t("models.column.inputShort")}</span>
                  <span className="ed-models__head ed-models__head--unit">{t("models.column.perMillion")}</span>
                </th>
                <th scope="col" className="ed-num" aria-label={t("models.column.output")}>
                  <span className="ed-models__head">{t("models.column.outputShort")}</span>
                  <span className="ed-models__head ed-models__head--unit">{t("models.column.perMillion")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((model) => {
                const included = isSubscriptionHarness(model.harness?.id);
                return (
                  <tr key={model.id}>
                    <th scope="row">
                      <span className="ed-models__name" title={model.name}>
                        <BrandIcon mark={PROVIDER_MARKS[model.provider]} size={16} />
                        <span className="ed-models__clip">{model.name}</span>
                      </span>
                      <span className="ed-models__source" title={model.source}>
                        {model.harness && model.company ? (
                          <span className="ed-models__source-mark">
                            <BrandIcon mark={HARNESS_MARKS[model.harness.id]} size={12} />
                          </span>
                        ) : null}
                        <span className="ed-models__clip">{model.source}</span>
                      </span>
                    </th>
                    <td className="ed-num">{model.contextTokens ? format.compact(model.contextTokens) : <span className="ed-visually-hidden">{t("models.unknown")}</span>}</td>
                    <td>
                      <ModelCapabilities capabilities={model.capabilities} />
                    </td>
                    <td className="ed-num">{price(model.inputPerMillion, included)}</td>
                    <td className="ed-num">{price(model.outputPerMillion, included)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
