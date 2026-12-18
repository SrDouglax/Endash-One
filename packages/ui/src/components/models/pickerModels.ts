import { useMemo } from "react";
import { providerName, type CatalogModel, type ModelCapability, type ProviderEntry } from "../../data/ProviderSource";
import type { HarnessId, ModelRef, PermissionMode, ProviderId } from "../../data/types";
import { useI18n, useProviders, useWorkspace } from "../../runtime/context";

export interface PickerModel {
  readonly id: string;
  readonly name: string;
  readonly provider: ProviderId;
  readonly harness: { readonly id: HarnessId; readonly name: string } | null;
  readonly entryId: string | null;
  readonly source: string;
  readonly contextTokens: number | null;
  readonly capabilities: readonly ModelCapability[];
  readonly inputPerMillion: number | null;
  readonly outputPerMillion: number | null;
}

export function catalogToPicker(model: CatalogModel, sourceName: string): PickerModel {
  return {
    id: model.id,
    name: model.name,
    provider: model.provider,
    harness: model.harness ? { id: model.harness, name: sourceName } : null,
    entryId: model.entryId,
    source: sourceName,
    contextTokens: model.contextTokens,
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
  return [model.name, model.source, model.provider, model.id].some((value) => value.toLowerCase().includes(needle));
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
      const names = new Map(providers.map((entry) => [entry.id, providerName(entry, text)]));
      return catalog
        .filter((model) => names.has(model.entryId))
        .map((model) => catalogToPicker(model, names.get(model.entryId) ?? model.entryId));
    }
    return snapshotModels.map((option) => ({
      id: option.model.id,
      name: option.model.name,
      provider: option.model.provider,
      harness: option.harness ? { id: option.harness.id, name: option.harness.name } : null,
      entryId: null,
      source: option.harness?.name ?? option.model.provider,
      contextTokens: null,
      capabilities: [],
      inputPerMillion: null,
      outputPerMillion: null,
    }));
  }, [available, catalog, providers, snapshotModels, text]);
}
