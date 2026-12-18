import { AudioLines, Eye, Lightbulb, Wrench, type LucideIcon } from "lucide-react";
import type { ModelCapability } from "../../data/ProviderSource";
import { useI18n } from "../../runtime/context";

const ORDER: readonly ModelCapability[] = ["tools", "reasoning", "vision", "audio"];

const ICONS: Record<ModelCapability, LucideIcon> = {
  tools: Wrench,
  reasoning: Lightbulb,
  vision: Eye,
  audio: AudioLines,
};

export function ModelCapabilities({ capabilities }: { readonly capabilities: readonly ModelCapability[] }) {
  const { t } = useI18n();
  const owned = new Set(capabilities);
  return (
    <ul className="ed-caps">
      {ORDER.map((capability) => {
        const Icon = ICONS[capability];
        const label = t(`models.capability.${capability}`);
        return owned.has(capability) ? (
          <li key={capability} className="ed-caps__item" title={label}>
            <Icon aria-hidden="true" size={14} strokeWidth={1.75} />
            <span className="ed-visually-hidden">{label}</span>
          </li>
        ) : (
          <li key={capability} className="ed-caps__item ed-caps__item--empty" aria-hidden="true" />
        );
      })}
    </ul>
  );
}
