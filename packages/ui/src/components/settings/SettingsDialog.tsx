import { Boxes, PlugZap, X } from "lucide-react";
import type { KeyboardEvent } from "react";
import { useI18n, useRuntime, useView } from "../../runtime/context";
import type { SettingsSection } from "../../state/ViewStore";
import { IconButton } from "../common/Button";
import { Dialog } from "../common/Dialog";
import { ModelsSection } from "./ModelsSection";
import { ProvidersSection } from "./ProvidersSection";

const SECTIONS: readonly { readonly id: SettingsSection; readonly icon: typeof PlugZap }[] = [
  { id: "providers", icon: PlugZap },
  { id: "models", icon: Boxes },
];

export function SettingsDialog() {
  const runtime = useRuntime();
  const { t } = useI18n();
  const section = useView((state) => state.settings);
  const close = () => runtime.view.openSettings(null);

  const onTabKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const delta = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 0;
    if (!delta) return;
    event.preventDefault();
    const next = SECTIONS[(index + delta + SECTIONS.length) % SECTIONS.length];
    if (!next) return;
    runtime.view.openSettings(next.id);
    document.getElementById(`ed-settings-tab-${next.id}`)?.focus();
  };

  return (
    <Dialog open={section !== null} title={t("settings.title")} onClose={close} size="lg" hideTitle>
      <div className="ed-settings">
        <nav className="ed-settings__nav">
          <p className="ed-settings__nav-title" aria-hidden="true">
            {t("settings.title")}
          </p>
          <div role="tablist" aria-orientation="vertical" aria-label={t("settings.sections")}>
            {SECTIONS.map((entry, index) => {
              const Icon = entry.icon;
              const selected = section === entry.id;
              return (
                <button
                  key={entry.id}
                  id={`ed-settings-tab-${entry.id}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls="ed-settings-panel"
                  tabIndex={selected ? 0 : -1}
                  className="ed-settings__tab"
                  onClick={() => runtime.view.openSettings(entry.id)}
                  onKeyDown={(event) => onTabKey(event, index)}
                >
                  <Icon aria-hidden="true" />
                  {t(entry.id === "providers" ? "providers.title" : "models.title")}
                </button>
              );
            })}
          </div>
        </nav>
        <div id="ed-settings-panel" role="tabpanel" aria-labelledby={`ed-settings-tab-${section ?? "providers"}`} className="ed-settings__panel">
          {section === "models" ? <ModelsSection /> : <ProvidersSection />}
        </div>
        <IconButton className="ed-settings__close" icon={X} label={t("settings.close")} onClick={close} tooltipSide="left" />
      </div>
    </Dialog>
  );
}
