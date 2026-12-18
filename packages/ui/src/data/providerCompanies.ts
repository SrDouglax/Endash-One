import { providerName, type ProviderBrand, type ProviderEntry } from "./ProviderSource";
import type { HarnessId, LocalizedText, ProviderId } from "./types";

export type CompanyId = "anthropic" | "openai" | "google";

export type ProviderSourceInfo = Pick<ProviderEntry, "id" | "name" | "label" | "kind" | "brand">;

export interface CompanyGroup<T extends ProviderSourceInfo> {
  readonly key: string;
  readonly company: CompanyId | null;
  readonly entries: readonly T[];
}

const ORDER: readonly CompanyId[] = ["anthropic", "openai", "google"];

const NAMES: Readonly<Record<CompanyId, string>> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  google: "Google",
};

const HARNESS_COMPANY: Readonly<Partial<Record<HarnessId, CompanyId>>> = {
  claudeCode: "anthropic",
  codex: "openai",
  antigravity: "google",
};

export class ProviderCompanies {
  static isCompany(id: string): id is CompanyId {
    return (ORDER as readonly string[]).includes(id);
  }

  static name(id: CompanyId): string {
    return NAMES[id];
  }

  static rank(id: CompanyId | null): number {
    return id ? ORDER.indexOf(id) : ORDER.length;
  }

  static ofHarness(id: HarnessId | null | undefined): CompanyId | null {
    return id ? (HARNESS_COMPANY[id] ?? null) : null;
  }

  static ofProvider(id: ProviderId): CompanyId | null {
    return ProviderCompanies.isCompany(id) ? id : null;
  }

  static ofBrand(brand: ProviderBrand): CompanyId | null {
    if (brand.kind === "harness") return ProviderCompanies.ofHarness(brand.id);
    if (brand.kind === "provider" || brand.kind === "company") return ProviderCompanies.isCompany(brand.id) ? brand.id : null;
    return null;
  }

  static owner(entry: ProviderSourceInfo, text: (message: LocalizedText) => string): string {
    const company = ProviderCompanies.ofBrand(entry.brand);
    return company ? NAMES[company] : providerName(entry, text);
  }

  static connection(entry: ProviderSourceInfo, named = false): LocalizedText {
    const { brand } = entry;
    if (brand.kind === "harness") {
      if (ProviderCompanies.ofHarness(brand.id)) return { key: "providers.connection.subscription", params: { name: entry.name } };
      if (brand.id === "acp") return { key: "providers.connection.custom" };
      return named ? { key: "providers.connection.programVia", params: { name: entry.name } } : { key: "providers.connection.program" };
    }
    if (brand.kind === "generic") return { key: "providers.connection.endpoint" };
    if (ProviderCompanies.ofBrand(brand)) return { key: "providers.connection.apiKey" };
    return named ? { key: "providers.connection.apiKeyVia", params: { name: entry.name } } : { key: "providers.connection.apiKey" };
  }

  static harnessConnection(harness: { readonly id: HarnessId; readonly name: string }): LocalizedText {
    if (ProviderCompanies.ofHarness(harness.id)) return { key: "providers.connection.subscription", params: { name: harness.name } };
    if (harness.id === "acp") return { key: "providers.connection.custom" };
    return { key: "providers.connection.programVia", params: { name: harness.name } };
  }

  static kind(harness: { readonly id: HarnessId; readonly name: string } | null): LocalizedText {
    if (!harness) return { key: "node.kind.api" };
    if (ProviderCompanies.ofHarness(harness.id)) return { key: "node.kind.subscription" };
    return { key: "node.kind.program", params: { name: harness.name } };
  }

  static group<T extends ProviderSourceInfo>(entries: readonly T[]): readonly CompanyGroup<T>[] {
    const companies = new Map<CompanyId, T[]>();
    const others: CompanyGroup<T>[] = [];
    for (const entry of entries) {
      const company = ProviderCompanies.ofBrand(entry.brand);
      if (!company) {
        others.push({ key: entry.id, company: null, entries: [entry] });
        continue;
      }
      const list = companies.get(company);
      if (list) list.push(entry);
      else companies.set(company, [entry]);
    }
    const owned = ORDER.flatMap((company) => {
      const list = companies.get(company);
      if (!list) return [];
      const ordered = [...list].sort((a, b) => ProviderCompanies.weight(a) - ProviderCompanies.weight(b));
      return [{ key: company, company, entries: ordered }];
    });
    const placed = [...others].sort((a, b) => ProviderCompanies.place(a.entries[0]) - ProviderCompanies.place(b.entries[0]));
    return [...owned, ...placed];
  }

  private static weight(entry: ProviderSourceInfo): number {
    return entry.brand.kind === "harness" ? 0 : 1;
  }

  private static place(entry: ProviderSourceInfo | undefined): number {
    if (!entry) return 4;
    const { brand } = entry;
    if (brand.kind === "provider") return 0;
    if (brand.kind === "harness" && brand.id !== "acp") return 1;
    if (brand.kind === "generic") return 2;
    return 3;
  }
}
