import { useMemo } from "react";
import type { CatalogModel, ModelCapability } from "../../data/ProviderSource";
import type { HarnessId, ProviderId } from "../../data/types";
import { useProviders, useWorkspace } from "../../runtime/context";

export interface PickerModel {
  readonly id: string;
  readonly name: string;
  readonly provider: ProviderId;
  readonly harness: { readonly id: HarnessId; readonly name: string } | null;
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
    source: sourceName,
    contextTokens: model.contextTokens,
    capabilities: model.capabilities,
    inputPerMillion: model.inputPerMillion,
    outputPerMillion: model.outputPerMillion,
  };
}

export function matchesQuery(model: PickerModel, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return [model.name, model.source, model.provider, model.id].some((value) => value.toLowerCase().includes(needle));
}

const CHILD_PROVIDERS: ReadonlySet<string> = new Set([
  "endash.providers.openai",
  "endash.providers.anthropic",
  "endash.providers.google",
  "endash.providers.openrouter",
  "endash.providers.compatible",
]);

export function childModels(models: readonly PickerModel[]): readonly PickerModel[] {
  return models.filter((model) => {
    if (model.harness) return false;
    const split = model.id.indexOf("::");
    return split <= 0 || CHILD_PROVIDERS.has(model.id.slice(0, split));
  });
}

export function usePickerModels(): readonly PickerModel[] {
  const available = useProviders((state) => state.available);
  const catalog = useProviders((state) => state.models);
  const providers = useProviders((state) => state.providers);
  const snapshotModels = useWorkspace((state) => state.models);
  return useMemo(() => {
    if (available && catalog.length > 0) {
      const names = new Map(providers.map((entry) => [entry.id, entry.name]));
      return catalog
        .filter((model) => names.has(model.entryId))
        .map((model) => catalogToPicker(model, names.get(model.entryId) ?? model.entryId));
    }
    return snapshotModels.map((option) => ({
      id: option.model.id,
      name: option.model.name,
      provider: option.model.provider,
      harness: option.harness ? { id: option.harness.id, name: option.harness.name } : null,
      source: option.harness?.name ?? option.model.provider,
      contextTokens: null,
      capabilities: [],
      inputPerMillion: null,
      outputPerMillion: null,
    }));
  }, [available, catalog, providers, snapshotModels]);
}
