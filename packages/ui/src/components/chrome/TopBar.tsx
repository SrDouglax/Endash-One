import { Bug, CircleArrowUp, Settings, Settings2, ShieldCheck, Volume2, VolumeX, WifiOff } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type MouseEvent } from "react";
import { useConnectionState, useI18n, useMotionSnapshot, useOnboarding, useRuntime, useThemeSnapshot, useView, useWorkspace } from "../../runtime/context";
import { AgentGraph } from "../../state/AgentGraph";
import type { ThemePreference } from "../../theme/ThemeController";
import type { MotionChoice } from "../../theme/MotionPreference";
import type { SoundChoice } from "../../theme/SoundPreference";
import { Button, IconButton } from "../common/Button";
import { LanguagePicker } from "../common/LanguagePicker";
import { ReportForm } from "../common/ReportForm";
import { Segmented } from "../common/Segmented";
import { useDismiss } from "../common/useDismiss";
import { BrandLogo } from "../brand/BrandLogo";
import { UsageFigures } from "./UsageFigures";
import { WindowControls } from "./WindowControls";

const INTERACTIVE = "button, a, input, select, textarea, label, [role='dialog'], [role='region'], .ed-popover";

export function TopBar() {
  const runtime = useRuntime();
  const { t } = useI18n();
  const frame = runtime.window;
  const onboarding = useOnboarding((state) => state.open);
  const running = useWorkspace((state) => AgentGraph.of(state).activeAgents().length);
  const connection = useConnectionState();

  const onDoubleClick = (event: MouseEvent<HTMLElement>) => {
    if (!frame || !(event.target instanceof Element) || event.target.closest(INTERACTIVE)) return;
    frame.toggleMaximize();
  };

  return (
    <header className="ed-topbar" data-frameless={frame ? "" : undefined} onDoubleClick={onDoubleClick}>
      <div className="ed-topbar__brand">
        <BrandLogo className="ed-topbar__logo" size={20} breathe={running === 0 && connection === "connected"} />
        <span className="ed-topbar__name">
          <span className="ed-visually-hidden">{t("app.name")}</span>
          <span aria-hidden="true">{t("app.wordmark")}</span>
        </span>
      </div>
      {onboarding ? (
        <div className="ed-topbar__side">
          <UpdateAction />
        </div>
      ) : (
        <TopBarTools />
      )}
      {frame ? <WindowControls frame={frame} /> : null}
    </header>
  );
}

function TopBarTools() {
  const runtime = useRuntime();
  const { t } = useI18n();
  const running = useWorkspace((state) => AgentGraph.of(state).activeAgents().length);

  return (
    <div className="ed-topbar__side">
      <ConnectionChip />
      <UsageFigures />
      <PermissionChip />
      <UpdateAction />
      <button
        type="button"
        className="ed-topbar__text-action"
        data-tone="danger"
        disabled={running === 0}
        title={running === 0 ? t("topBar.nothingRunning") : t("topBar.stopAllHint")}
        onClick={() => void runtime.controller.stopAll()}
      >
        {t("topBar.stopAll")}
      </button>
      <SoundToggle />
      {runtime.services.available ? <ReportButton /> : null}
      <IconButton icon={Settings} label={t("settings.open")} onClick={() => runtime.view.openSettings("providers")} />
      <DisplaySettings />
    </div>
  );
}

const IDLE_UPDATE = { status: "idle" } as const;
const NO_SUBSCRIPTION = () => () => undefined;

function UpdateAction() {
  const runtime = useRuntime();
  const { t } = useI18n();
  const updates = runtime.updates;
  const state = useSyncExternalStore(updates?.subscribe ?? NO_SUBSCRIPTION, updates?.getSnapshot ?? (() => IDLE_UPDATE));
  const running = useWorkspace((current) => AgentGraph.of(current).activeAgents().length);
  if (!updates || state.status !== "ready") return null;
  if (running > 0) {
    return (
      <span className="ed-topbar__update" data-waiting="" role="status" tabIndex={0} title={t("topBar.updateBusy", { version: state.version })}>
        <CircleArrowUp aria-hidden="true" />
        {t("topBar.updateReady")}
      </span>
    );
  }
  return (
    <button
      type="button"
      className="ed-topbar__text-action ed-topbar__update"
      title={t("topBar.updateHint", { version: state.version })}
      onClick={() => updates.restart()}
    >
      <CircleArrowUp aria-hidden="true" />
      {t("topBar.update")}
    </button>
  );
}

function ConnectionChip() {
  const { t } = useI18n();
  const state = useConnectionState();
  if (state === "connected") return null;
  return (
    <span className="ed-chip ed-topbar__connection" data-tone={state === "disconnected" ? "danger" : "warn"} role="status">
      <WifiOff aria-hidden="true" />
      {t(`connection.${state}`)}
    </span>
  );
}

function PermissionChip() {
  const runtime = useRuntime();
  const { t } = useI18n();
  const { tokens } = useThemeSnapshot();
  const { reduced } = useMotionSnapshot();
  const mode = useWorkspace((state) => state.permissionMode);
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(popoverRef, open, close, buttonRef);
  return (
    <div className="ed-popover-anchor">
      <button
        ref={buttonRef}
        type="button"
        className="ed-permission"
        data-mode={mode}
        title={t(`permission.mode.${mode}`)}
        aria-expanded={open}
        aria-controls="ed-permission-detail"
        onClick={() => setOpen(!open)}
      >
        <ShieldCheck aria-hidden="true" />
        <span className="ed-visually-hidden">{t("permission.title")}</span>
        <span>{t(`permission.mode.${mode}`)}</span>
      </button>
      <AnimatePresence>
      {open ? (
        <motion.div
          ref={popoverRef}
          id="ed-permission-detail"
          className="ed-popover"
          role="region"
          aria-label={t("permission.title")}
          initial={{ opacity: 0, y: reduced ? 0 : -4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: reduced ? 0 : -2, transition: { duration: 0.08, ease: tokens.motion.easeIn } }}
          transition={{ opacity: { duration: 0.06, ease: tokens.motion.easeOut }, y: { duration: tokens.motion.durationMicro / 1000, ease: tokens.motion.easeOut } }}
        >
          <h2 className="ed-popover__title">{t(`permission.mode.${mode}`)}</h2>
          <p className="ed-popover__body">{t(`permission.detail.${mode}`)}</p>
          <p className="ed-popover__note">{t("permission.note")}</p>
          {runtime.services.available ? (
            <Button
              size="sm"
              icon={ShieldCheck}
              onClick={() => {
                close();
                runtime.view.openSettings("core");
              }}
            >
              {t("permission.open")}
            </Button>
          ) : null}
        </motion.div>
      ) : null}
      </AnimatePresence>
    </div>
  );
}

function SoundToggle() {
  const runtime = useRuntime();
  const { t } = useI18n();
  const sound = useSyncExternalStore(runtime.sound.subscribe, runtime.sound.getSnapshot);
  const muted = sound === "off";
  const toggle = useCallback(() => {
    const next = runtime.sound.getSnapshot() === "off" ? "on" : "off";
    runtime.sound.setChoice(next);
    runtime.view.announce(t(next === "off" ? "topBar.soundMuted" : "topBar.soundOn"));
  }, [runtime, t]);
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || !event.shiftKey || event.altKey || event.code !== "KeyM") return;
      event.preventDefault();
      toggle();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggle]);
  return (
    <IconButton
      icon={muted ? VolumeX : Volume2}
      label={t(muted ? "topBar.unmute" : "topBar.mute")}
      aria-keyshortcuts="Control+Shift+M"
      onClick={toggle}
    />
  );
}

function ReportButton() {
  const runtime = useRuntime();
  const { t } = useI18n();
  const theme = useThemeSnapshot();
  const motionSnapshot = useMotionSnapshot();
  const [open, setOpen] = useState(false);
  const [deliverable, setDeliverable] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(popoverRef, open, close, buttonRef);
  const toggle = () => {
    if (!open) void runtime.services.attempt(async (source) => setDeliverable(Boolean((await source.telemetry()).endpoint)));
    setOpen(!open);
  };
  return (
    <div className="ed-popover-anchor">
      <IconButton
        ref={buttonRef}
        icon={Bug}
        label={t("services.privacy.report")}
        aria-expanded={open}
        aria-controls="ed-report"
        tooltipSide="left"
        onClick={toggle}
      />
      <AnimatePresence>
      {open ? (
        <motion.div
          ref={popoverRef}
          id="ed-report"
          className="ed-popover ed-popover--end ed-report"
          role="region"
          aria-labelledby="ed-report-title"
          initial={{ opacity: 0, y: motionSnapshot.reduced ? 0 : -4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: motionSnapshot.reduced ? 0 : -2, transition: { duration: 0.08, ease: theme.tokens.motion.easeIn } }}
          transition={{ opacity: { duration: 0.06, ease: theme.tokens.motion.easeOut }, y: { duration: theme.tokens.motion.durationMicro / 1000, ease: theme.tokens.motion.easeOut } }}
        >
          <h2 id="ed-report-title" className="ed-popover__title">{t("services.privacy.report")}</h2>
          <p className="ed-popover__body">{t("services.privacy.reportDetail")}</p>
          <ReportForm deliverable={deliverable} autoFocus conceal={popoverRef} />
        </motion.div>
      ) : null}
      </AnimatePresence>
    </div>
  );
}

function DisplaySettings() {
  const runtime = useRuntime();
  const i18n = useI18n();
  const { t } = i18n;
  const theme = useThemeSnapshot();
  const motionSnapshot = useMotionSnapshot();
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(popoverRef, open, close, buttonRef);
  const themes: readonly ThemePreference[] = ["system", "light", "dark"];
  const motions: readonly MotionChoice[] = ["system", "reduced", "full"];
  const sounds: readonly SoundChoice[] = ["on", "off"];
  const sound = useSyncExternalStore(runtime.sound.subscribe, runtime.sound.getSnapshot);
  return (
    <div className="ed-popover-anchor">
      <IconButton
        ref={buttonRef}
        icon={Settings2}
        label={t("topBar.settings")}
        aria-expanded={open}
        aria-controls="ed-display-settings"
        tooltipSide="left"
        onClick={() => setOpen(!open)}
      />
      <AnimatePresence>
      {open ? (
        <motion.div
          ref={popoverRef}
          id="ed-display-settings"
          className="ed-popover ed-popover--end ed-display"
          role="region"
          aria-label={t("topBar.settings")}
          initial={{ opacity: 0, y: motionSnapshot.reduced ? 0 : -4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: motionSnapshot.reduced ? 0 : -2, transition: { duration: 0.08, ease: theme.tokens.motion.easeIn } }}
          transition={{ opacity: { duration: 0.06, ease: theme.tokens.motion.easeOut }, y: { duration: theme.tokens.motion.durationMicro / 1000, ease: theme.tokens.motion.easeOut } }}
        >
          <Segmented
            label={t("topBar.theme")}
            value={theme.preference}
            onChange={(value) => runtime.theme.setPreference(value)}
            options={themes.map((value) => ({ value, label: t(`topBar.themeChoice.${value}`) }))}
          />
          <Segmented
            label={t("topBar.motion")}
            value={motionSnapshot.choice}
            onChange={(value) => runtime.motion.setChoice(value)}
            options={motions.map((value) => ({ value, label: t(`topBar.motionChoice.${value}`) }))}
          />
          <Segmented
            label={t("topBar.sound")}
            value={sound}
            onChange={(value) => runtime.sound.setChoice(value)}
            options={sounds.map((value) => ({ value, label: t(`topBar.soundChoice.${value}`) }))}
          />
          <LanguagePicker label={t("topBar.language")} value={i18n.preference} onChange={(value) => runtime.i18n.setPreference(value)} />
        </motion.div>
      ) : null}
      </AnimatePresence>
    </div>
  );
}
