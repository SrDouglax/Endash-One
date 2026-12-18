import { providerName } from "../../data/ProviderSource";
import { RefreshCw, Search } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { BrandIcon } from "../../icons/BrandIcon";
import { HARNESS_MARKS, PROVIDER_MARKS } from "../../icons/brandMarks";
import { useI18n, useProviders, useRuntime } from "../../runtime/context";
import { Button } from "../common/Button";
import { catalogToPicker, matchesQuery } from "../models/pickerModels";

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

  const names = useMemo(() => new Map(providers.map((entry) => [entry.id, providerName(entry, text)])), [providers, text]);
  const sources = useMemo(() => providers.filter((entry) => catalog.some((model) => model.entryId === entry.id)), [providers, catalog]);
  const rows = useMemo(
    () =>
      catalog
        .filter((model) => entryId === "all" || model.entryId === entryId)
        .map((model) => catalogToPicker(model, names.get(model.entryId) ?? model.entryId))
        .filter((model) => matchesQuery(model, query)),
    [catalog, entryId, names, query],
  );

  const price = (value: number | null, included: boolean) =>
    value === null ? (included ? t("models.included") : t("models.unknown")) : format.usd(value);

  return (
    <section className="ed-settings__section" aria-labelledby="ed-models-title">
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
        <select id={filterId} className="ed-input ed-select" value={entryId} onChange={(event) => setEntryId(event.target.value)}>
          <option value="all">{t("models.allProviders")}</option>
          {sources.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {providerName(entry, text)}
            </option>
          ))}
        </select>
        <span id={countId} className="ed-settings__note" role="status">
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
            <thead>
              <tr>
                <th scope="col">{t("models.column.name")}</th>
                <th scope="col">{t("models.column.source")}</th>
                <th scope="col" className="ed-num">
                  {t("models.column.context")}
                </th>
                <th scope="col">{t("models.column.capabilities")}</th>
                <th scope="col" className="ed-num">
                  {t("models.column.input")}
                </th>
                <th scope="col" className="ed-num">
                  {t("models.column.output")}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((model) => {
                const included = model.harness !== null;
                return (
                  <tr key={model.id}>
                    <th scope="row">
                      <span className="ed-models__name">
                        <BrandIcon mark={PROVIDER_MARKS[model.provider]} size={16} />
                        {model.name}
                      </span>
                    </th>
                    <td>
                      <span className="ed-models__source">
                        {model.harness ? <BrandIcon mark={HARNESS_MARKS[model.harness.id]} size={14} /> : null}
                        {model.source}
                      </span>
                    </td>
                    <td className="ed-num">{model.contextTokens ? format.compact(model.contextTokens) : t("models.unknown")}</td>
                    <td>
                      <span className="ed-models__caps">
                        {model.capabilities.map((capability) => (
                          <span key={capability} className="ed-tag">
                            {t(`models.capability.${capability}`)}
                          </span>
                        ))}
                      </span>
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
