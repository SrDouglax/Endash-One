import { Boxes, Brain, Cable, Compass, FolderInput, GitBranch, History, Lock, PlugZap, Puzzle, ShieldCheck, X } from "lucide-react";
import { motion } from "motion/react";
import { EASE_OUT } from "../../motion/presets";
import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { useI18n, useMotionSnapshot, useRuntime, useView } from "../../runtime/context";
import type { SettingsSection } from "../../state/ViewStore";
import { IconButton } from "../common/Button";
import { Dialog } from "../common/Dialog";
import { ModelsSection } from "./ModelsSection";
import { ProvidersSection } from "./ProvidersSection";
import { CoreSection } from "./services/CoreSection";
import { ExtensionsSection } from "./services/ExtensionsSection";
import { HistorySection } from "./services/HistorySection";
import { ImportsSection } from "./services/ImportsSection";
import { McpSection } from "./services/McpSection";
import { MemorySection } from "./services/MemorySection";
import { PrivacySection } from "./services/PrivacySection";
import { WorkSection } from "./services/WorkSection";
import { ErrorBoundary } from "../common/ErrorBoundary";

interface SectionEntry {
  readonly id: SettingsSection;
  readonly icon: typeof PlugZap;
  readonly services: boolean;
  readonly view: () => ReactNode;
}

const ALL_SECTIONS: readonly SectionEntry[] = [
  { id: "providers", icon: PlugZap, services: false, view: () => <ProvidersSection /> },
  { id: "models", icon: Boxes, services: false, view: () => <ModelsSection /> },
  { id: "core", icon: ShieldCheck, services: true, view: () => <CoreSection /> },
  { id: "memory", icon: Brain, services: true, view: () => <MemorySection /> },
  { id: "work", icon: GitBranch, services: true, view: () => <WorkSection /> },
  { id: "mcp", icon: Cable, services: true, view: () => <McpSection /> },
  { id: "imports", icon: FolderInput, services: true, view: () => <ImportsSection /> },
  { id: "extensions", icon: Puzzle, services: true, view: () => <ExtensionsSection /> },
  { id: "history", icon: History, services: true, view: () => <HistorySection /> },
  { id: "privacy", icon: Lock, services: true, view: () => <PrivacySection /> },
];

export function SettingsDialog() {
  const runtime = useRuntime();
  const { t } = useI18n();
  const section = useView((state) => state.settings);
  const SECTIONS = ALL_SECTIONS.filter((entry) => !entry.services || runtime.services.available);
  const active = SECTIONS.find((entry) => entry.id === section) ?? SECTIONS[0];
  const close = () => runtime.view.openSettings(null);
  const { reduced } = useMotionSnapshot();
  const panelRef = useRef<HTMLDivElement>(null);
  const shown = active?.id;
  useLayoutEffect(() => {
    panelRef.current?.scrollTo({ top: 0 });
  }, [shown]);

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
                  {t(`settings.section.${entry.id}`)}
                </button>
              );
            })}
          </div>
          <button type="button" className="ed-settings__tab ed-settings__setup" onClick={() => runtime.onboarding.reopen()}>
            <Compass aria-hidden="true" />
            {t("settings.setupAgain")}
          </button>
        </nav>
        <div id="ed-settings-panel" role="tabpanel" aria-labelledby={`ed-settings-tab-${active?.id ?? "providers"}`} className="ed-settings__panel ed-scroll-fade" ref={panelRef}>
          {section !== null && active ? (
            <motion.div
              key={active.id}
              initial={{ opacity: 0, y: reduced ? 0 : 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ opacity: { duration: 0.16, ease: EASE_OUT }, y: { duration: 0.24, ease: EASE_OUT } }}
            >
              <ErrorBoundary resetKey={active.id}>{active.view()}</ErrorBoundary>
            </motion.div>
          ) : null}
        </div>
        <IconButton className="ed-settings__close" icon={X} label={t("settings.close")} onClick={close} tooltipSide="left" />
      </div>
    </Dialog>
  );
}
