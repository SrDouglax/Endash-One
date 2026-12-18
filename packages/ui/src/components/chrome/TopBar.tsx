import { Inbox, OctagonX, Settings, Settings2, ShieldCheck, WifiOff } from "lucide-react";
import { motion } from "motion/react";
import { useCallback, useRef, useState, type MouseEvent } from "react";
import { SUPPORTED_LOCALES, type LocaleCode } from "../../i18n/locales";
import { useConnectionState, useI18n, useMotionSnapshot, useOnboarding, useRuntime, useThemeSnapshot, useView, useWorkspace } from "../../runtime/context";
import { AgentGraph } from "../../state/AgentGraph";
import type { ThemePreference } from "../../theme/ThemeController";
import type { MotionChoice } from "../../theme/MotionPreference";
import { Button, IconButton } from "../common/Button";
import { Segmented } from "../common/Segmented";
import { useDismiss } from "../common/useDismiss";
import { BrandLogo } from "../brand/BrandLogo";
import { ApprovalInbox } from "../inbox/ApprovalInbox";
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
        <span className="ed-topbar__name">{t("app.name")}</span>
      </div>
      {onboarding ? <span className="ed-topbar__spacer" /> : <TopBarTools />}
      {frame ? <WindowControls frame={frame} /> : null}
    </header>
  );
}

function TopBarTools() {
  const runtime = useRuntime();
  const { t, format } = useI18n();
  const { tokens } = useThemeSnapshot();
  const approvals = useWorkspace((state) => state.approvals.length);
  const running = useWorkspace((state) => AgentGraph.of(state).activeAgents().length);
  const limit = useWorkspace((state) => state.creditLimit);
  const inboxOpen = useView((state) => state.inboxOpen);
  const inboxRef = useRef<HTMLButtonElement>(null);
  const ratio = limit.limit !== null && limit.limit > 0 ? Math.min(1, limit.used / limit.limit) : 0;
  const usage =
    limit.limit === null
      ? t("credit.unlimited", { used: format.credits(limit.used) })
      : t(`credit.usage.${limit.window}`, { used: format.credits(limit.used), limit: format.credits(limit.limit) });

  return (
    <div className="ed-topbar__side">
      <ConnectionChip />
      <div className="ed-topbar__credit" title={ratio >= 0.85 ? t("credit.nearLimit") : undefined}>
        <span className="ed-topbar__credit-text">{usage}</span>
        {limit.limit !== null ? (
          <span
            className="ed-meter"
            role="meter"
            aria-label={t("credit.label")}
            aria-valuemin={0}
            aria-valuemax={limit.limit}
            aria-valuenow={limit.used}
            aria-valuetext={usage}
          >
            <motion.span
              className="ed-meter__fill"
              data-high={ratio >= 0.85 || undefined}
              initial={false}
              animate={{ scaleX: ratio }}
              transition={{ duration: tokens.motion.durationComponent / 1000, ease: tokens.motion.easeOut }}
            />
          </span>
        ) : null}
      </div>
      <PermissionChip />
      <div className="ed-topbar__inbox">
        <Button
          ref={inboxRef}
          size="sm"
          tone={approvals > 0 ? "secondary" : "ghost"}
          icon={Inbox}
          className="ed-topbar__inbox-button"
          data-pending={approvals > 0 || undefined}
          aria-expanded={inboxOpen}
          aria-controls="ed-inbox"
          aria-haspopup="dialog"
          onClick={() => runtime.view.setInboxOpen(!inboxOpen)}
        >
          {t("inbox.button", { count: approvals })}
        </Button>
        <ApprovalInbox anchorRef={inboxRef} />
      </div>
      <Button
        size="sm"
        tone="danger"
        icon={OctagonX}
        disabled={running === 0}
        title={running === 0 ? t("topBar.nothingRunning") : t("topBar.stopAllHint")}
        onClick={() => void runtime.controller.stopAll()}
      >
        {t("topBar.stopAll")}
      </Button>
      <IconButton icon={Settings} label={t("settings.open")} onClick={() => runtime.view.openSettings("providers")} />
      <DisplaySettings />
    </div>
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
      {open ? (
        <motion.div
          ref={popoverRef}
          id="ed-permission-detail"
          className="ed-popover"
          role="region"
          aria-label={t("permission.title")}
          initial={{ opacity: 0, y: reduced ? 0 : -4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: tokens.motion.durationMicro / 1000, ease: tokens.motion.easeOut }}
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
      {open ? (
        <motion.div
          ref={popoverRef}
          id="ed-display-settings"
          className="ed-popover ed-popover--end ed-display"
          role="region"
          aria-label={t("topBar.settings")}
          initial={{ opacity: 0, y: motionSnapshot.reduced ? 0 : -4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: theme.tokens.motion.durationMicro / 1000, ease: theme.tokens.motion.easeOut }}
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
          <label className="ed-field">
            <span className="ed-field__label">{t("topBar.language")}</span>
            <select
              className="ed-input ed-select"
              value={i18n.preference}
              onChange={(event) => runtime.i18n.setPreference(event.target.value as LocaleCode | "system")}
            >
              <option value="system">{t("topBar.languageSystem")}</option>
              {SUPPORTED_LOCALES.map((locale) => (
                <option key={locale.code} value={locale.code} lang={locale.code}>
                  {locale.nativeName}
                </option>
              ))}
            </select>
          </label>
        </motion.div>
      ) : null}
    </div>
  );
}
