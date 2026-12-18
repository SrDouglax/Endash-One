import { useMemo } from "react";
import { providerName, type CatalogModel, type ModelCapability, type ProviderEntry } from "../../data/ProviderSource";
import { ProviderCompanies, type CompanyId } from "../../data/providerCompanies";
import type { HarnessId, LocalizedText, ModelRef, PermissionMode, ProviderId } from "../../data/types";
import { useI18n, useProviders, useWorkspace } from "../../runtime/context";

export interface PickerModel {
  readonly id: string;
  readonly name: string;
  readonly provider: ProviderId;
  readonly harness: { readonly id: HarnessId; readonly name: string } | null;
  readonly entryId: string | null;
  readonly company: CompanyId | null;
  readonly owner: string;
  readonly connection: string;
  readonly source: string;
  readonly contextTokens: number | null;
  readonly capabilities: readonly ModelCapability[];
  readonly inputPerMillion: number | null;
  readonly outputPerMillion: number | null;
  readonly recommended?: boolean;
}

type Text = (message: LocalizedText) => string;

export function catalogToPicker(model: CatalogModel, entry: ProviderEntry | undefined, text: Text): PickerModel {
  const name = entry ? providerName(entry, text) : model.entryId;
  const company = entry ? ProviderCompanies.ofBrand(entry.brand) : ProviderCompanies.ofHarness(model.harness);
  return {
    id: model.id,
    name: model.name,
    provider: model.provider,
    harness: model.harness ? { id: model.harness, name } : null,
    entryId: model.entryId,
    company,
    owner: company ? ProviderCompanies.name(company) : name,
    connection: entry ? text(ProviderCompanies.connection(entry)) : name,
    source: entry ? text(ProviderCompanies.connection(entry, true)) : name,
    contextTokens: model.contextTokens,
    recommended: model.recommended,
    capabilities: model.capabilities,
    inputPerMillion: model.inputPerMillion,
    outputPerMillion: model.outputPerMillion,
  };
}

export interface CurrentModel {
  readonly model: ModelRef;
  readonly harness: { readonly id: HarnessId } | null;
}

function modelPart(id: string): string {
  const index = id.indexOf("::");
  return index > 0 ? id.slice(index + 2) : id;
}

function entryPart(id: string): string | null {
  const index = id.indexOf("::");
  return index > 0 ? id.slice(0, index) : null;
}

export function matchPickerModel(models: readonly PickerModel[], current: CurrentModel): PickerModel | null {
  const exact = models.find((model) => model.id === current.model.id);
  if (exact) return exact;
  const entry = entryPart(current.model.id);
  const part = modelPart(current.model.id);
  const sameSource = (model: PickerModel) =>
    entry
      ? model.entryId === entry
      : current.harness
        ? model.harness?.id === current.harness.id
        : model.harness === null && model.provider === current.model.provider;
  const byPart = models.find((model) => sameSource(model) && modelPart(model.id) === part);
  if (byPart) return byPart;
  const named = models.filter((model) => model.name === current.model.name);
  return named.find(sameSource) ?? named.find((model) => model.provider === current.model.provider) ?? null;
}

export function matchesQuery(model: PickerModel, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return [model.name, model.source, model.owner, model.provider, model.id].some((value) => value.toLowerCase().includes(needle));
}

export function childModels(
  models: readonly PickerModel[],
  providers: readonly ProviderEntry[],
  mode: PermissionMode,
): readonly PickerModel[] {
  const modes = new Map(providers.map((entry) => [entry.id, entry.enforceableModes]));
  return models.filter((model) => {
    const entryId = model.entryId ?? (model.id.includes("::") ? model.id.slice(0, model.id.indexOf("::")) : null);
    const allowed = entryId ? modes.get(entryId) : undefined;
    return allowed === undefined || allowed.includes(mode);
  });
}

export function usePickerModels(): readonly PickerModel[] {
  const available = useProviders((state) => state.available);
  const catalog = useProviders((state) => state.models);
  const providers = useProviders((state) => state.providers);
  const snapshotModels = useWorkspace((state) => state.models);
  const { text } = useI18n();
  return useMemo(() => {
    if (available && catalog.length > 0) {
      const entries = new Map(providers.map((entry) => [entry.id, entry]));
      return catalog.filter((model) => entries.has(model.entryId)).map((model) => catalogToPicker(model, entries.get(model.entryId), text));
    }
    return snapshotModels.map((option) => {
      const company = option.harness ? ProviderCompanies.ofHarness(option.harness.id) : ProviderCompanies.ofProvider(option.model.provider);
      const connection: LocalizedText = option.harness
        ? company
          ? { key: "providers.connection.subscription", params: { name: option.harness.name } }
          : { key: "providers.connection.programVia", params: { name: option.harness.name } }
        : { key: "providers.connection.apiKey" };
      return {
        id: option.model.id,
        name: option.model.name,
        provider: option.model.provider,
        harness: option.harness ? { id: option.harness.id, name: option.harness.name } : null,
        entryId: null,
        company,
        owner: company ? ProviderCompanies.name(company) : (option.harness?.name ?? option.model.provider),
        connection: text(connection),
        source: text(connection),
        contextTokens: null,
        capabilities: [],
        inputPerMillion: null,
        outputPerMillion: null,
      };
    });
  }, [available, catalog, providers, snapshotModels, text]);
}
