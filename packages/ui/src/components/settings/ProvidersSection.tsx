import { AnimatePresence, motion } from "motion/react";
import { EASE_IN, EASE_OUT } from "../../motion/presets";
import { Download, KeyRound, LogIn, RefreshCw, RotateCw, Server, SquareTerminal, Trash, type LucideIcon } from "lucide-react";
import { useId, useMemo, useState, type FormEvent } from "react";
import { providerName, type ProviderEntry, type ProviderHealth } from "../../data/ProviderSource";
import { ProviderCompanies, type CompanyGroup } from "../../data/providerCompanies";
import type { LocalizedText } from "../../data/types";
import { BrandIcon } from "../../icons/BrandIcon";
import { COMPANY_MARKS, HARNESS_MARKS, PROVIDER_MARKS, type BrandMark } from "../../icons/brandMarks";
import { useI18n, useProviders, useRuntime } from "../../runtime/context";
import { Button } from "../common/Button";
import { Dialog } from "../common/Dialog";
import { splitArguments } from "./services/arguments";

const HEALTH_TONE: Readonly<Record<ProviderHealth, "ok" | "warn" | "danger" | "muted">> = {
  ready: "ok",
  needsLogin: "warn",
  needsUpdate: "warn",
  notInstalled: "muted",
  needsKey: "muted",
  unreachable: "danger",
  checking: "muted",
};

type Confirmation = { readonly kind: "install" | "update"; readonly entry: ProviderEntry };

export function markFor(entry: ProviderEntry): BrandMark | null {
  if (entry.brand.kind === "provider") return PROVIDER_MARKS[entry.brand.id];
  if (entry.brand.kind === "harness") return HARNESS_MARKS[entry.brand.id];
  if (entry.brand.kind === "company") return COMPANY_MARKS[entry.brand.id];
  return null;
}

export function ProvidersSection() {
  const runtime = useRuntime();
  const { t } = useI18n();
  const status = useProviders((state) => state.status);

  return (
    <section className="ed-settings__section" aria-labelledby="ed-providers-title">
      <header className="ed-settings__head">
        <h3 id="ed-providers-title" className="ed-settings__title">
          {t("providers.title")}
        </h3>
        <ProvidersCheck />
      </header>
      {status === "loading" ? <p className="ed-settings__note">{t("providers.health.checking")}</p> : null}
      {status === "failed" ? (
        <div className="ed-callout ed-callout--danger" role="alert">
          <p>{t("providers.loadFailed")}</p>
          <Button size="sm" tone="secondary" icon={RotateCw} onClick={() => void runtime.providers.retry()}>
            {t("services.retry")}
          </Button>
        </div>
      ) : null}
      <ProviderGroups />
    </section>
  );
}

export function ProvidersCheck() {
  const runtime = useRuntime();
  const { t, format } = useI18n();
  const providers = useProviders((state) => state.providers);
  const checking = providers.some((entry) => entry.operation === "detecting");
  const checkedAt = providers.reduce<number | null>((latest, entry) => (entry.checkedAt && (!latest || entry.checkedAt > latest) ? entry.checkedAt : latest), null);
  return (
    <div className="ed-providers__check">
      <Button size="sm" icon={RefreshCw} busy={checking} onClick={() => void runtime.providers.detect()}>
        {t("providers.action.refreshAll")}
      </Button>
      <AnimatePresence initial={false}>
        {checkedAt && !checking ? (
          <motion.span
            className="ed-providers__checked"
            title={format.absoluteTime(checkedAt)}
            initial={{ opacity: 0, x: -4 }}
            animate={{ opacity: 1, x: 0, transition: { duration: 0.2, ease: EASE_OUT } }}
            exit={{ opacity: 0, transition: { duration: 0.1, ease: EASE_IN } }}
          >
            {t("providers.checked", { time: format.relativeTime(checkedAt) })}
          </motion.span>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

export function companyMark(group: CompanyGroup<ProviderEntry>): BrandMark | null {
  if (group.company) return COMPANY_MARKS[group.company];
  const first = group.entries[0];
  return first ? markFor(first) : null;
}

export function companyName(group: CompanyGroup<ProviderEntry>, text: (message: LocalizedText) => string): string {
  if (group.company) return ProviderCompanies.name(group.company);
  const first = group.entries[0];
  return first ? providerName(first, text) : group.key;
}

export function ProviderGroups({ headingLevel = 4 }: { readonly headingLevel?: 3 | 4 }) {
  const { text } = useI18n();
  const providers = useProviders((state) => state.providers);
  const [confirming, setConfirming] = useState<Confirmation | null>(null);
  const [keyFor, setKeyFor] = useState<string | null>(null);
  const Heading = headingLevel === 3 ? "h3" : "h4";
  const groups = useMemo(() => ProviderCompanies.group(providers), [providers]);

  return (
    <div className="ed-providers">
      {groups.map((group) => {
        const mark = companyMark(group);
        const name = companyName(group, text);
        return (
          <div key={group.key} className="ed-providers__group">
            <div className="ed-providers__group-head">
              <span className="ed-providers__group-mark" aria-hidden="true">
                {mark ? <BrandIcon mark={mark} size={20} /> : <Server className="ed-provider__generic" />}
              </span>
              <Heading className="ed-providers__group-title">{name}</Heading>
            </div>
            <ul className="ed-providers__list" aria-label={name}>
              {group.entries.map((entry) => (
                <ProviderRow
                  key={entry.id}
                  entry={entry}
                  editingKey={keyFor === entry.id}
                  onEditKey={(open) => setKeyFor(open ? entry.id : null)}
                  onConfirm={setConfirming}
                />
              ))}
            </ul>
          </div>
        );
      })}
      <ConfirmOperation confirmation={confirming} onClose={() => setConfirming(null)} />
    </div>
  );
}

function ConnectionMark({ entry }: { readonly entry: ProviderEntry }) {
  if (entry.brand.kind === "harness" && ProviderCompanies.ofHarness(entry.brand.id)) {
    const mark = markFor(entry);
    if (mark) return <BrandIcon mark={mark} size={24} />;
  }
  const Icon = entry.brand.kind === "harness" ? SquareTerminal : KeyRound;
  return <Icon className="ed-provider__generic" aria-hidden="true" />;
}

interface ProviderRowProps {
  readonly entry: ProviderEntry;
  readonly editingKey: boolean;
  readonly onEditKey: (open: boolean) => void;
  readonly onConfirm: (confirmation: Confirmation) => void;
}

function ProviderRow({ entry, editingKey, onEditKey, onConfirm }: ProviderRowProps) {
  const runtime = useRuntime();
  const { t, text, format } = useI18n();
  const health: ProviderHealth = entry.operation === "detecting" ? "checking" : entry.health === "needsUpdate" ? "ready" : entry.health;
  const unconfigured = entry.health === "notInstalled" && !entry.capabilities.setup && entry.capabilities.executable;
  const manualLogin = entry.health === "needsLogin" && !entry.capabilities.login;
  const busy = entry.operation !== null;
  const details = [
    entry.version
      ? entry.health === "needsUpdate" && entry.latestVersion
        ? t("providers.versionUpdate", { version: entry.version, latest: entry.latestVersion })
        : t("providers.version", { version: entry.version })
      : null,
    entry.account ? text(entry.account) : null,
    entry.keyHint ? t("providers.keyHint", { hint: entry.keyHint }) : null,
    entry.health === "ready" || entry.health === "needsUpdate" ? t("providers.models", { count: entry.modelCount }) : null,
  ].filter((value): value is string => Boolean(value));

  const actions: { readonly id: string; readonly label: string; readonly icon: LucideIcon; readonly tone: "primary" | "secondary" | "ghost"; readonly run: () => void }[] = [];
  const caps = entry.capabilities;
  if (entry.health === "notInstalled" && caps.setup) actions.push({ id: "install", label: t("providers.action.install"), icon: Download, tone: "secondary", run: () => onConfirm({ kind: "install", entry }) });
  if (entry.health === "needsUpdate" && caps.setup) actions.push({ id: "update", label: t("providers.action.update"), icon: Download, tone: "secondary", run: () => onConfirm({ kind: "update", entry }) });
  if (entry.health === "needsLogin" && caps.login) actions.push({ id: "login", label: t("providers.action.logIn"), icon: LogIn, tone: "secondary", run: () => void runtime.providers.logIn(entry.id) });
  if (caps.executable) {
    actions.push({
      id: "program",
      label: entry.executable ? t("providers.action.changeProgram") : t("providers.action.setProgram"),
      icon: SquareTerminal,
      tone: "secondary",
      run: () => onEditKey(!editingKey),
    });
  }
  if (caps.key) {
    actions.push({
      id: "key",
      label: entry.keyHint ? t("providers.action.replaceKey") : t("providers.action.addKey"),
      icon: KeyRound,
      tone: "secondary",
      run: () => onEditKey(!editingKey),
    });
    if (entry.keyHint) actions.push({ id: "remove", label: t("providers.action.removeKey"), icon: Trash, tone: "secondary", run: () => void runtime.providers.removeApiKey(entry.id) });
  }
  if (entry.health === "unreachable" || manualLogin) {
    const retry = { id: "retry", label: t("providers.action.retry"), icon: RefreshCw, tone: "secondary" as const, run: () => void runtime.providers.detect(entry.id) };
    if (entry.health === "unreachable") actions.unshift(retry);
    else actions.push(retry);
  }

  return (
    <li className="ed-provider" data-health={health} aria-busy={busy || undefined}>
      <span className="ed-provider__mark">
        <ConnectionMark entry={entry} />
      </span>
      <div className="ed-provider__body">
        <div className="ed-provider__line">
          <span className="ed-provider__name">{text(ProviderCompanies.connection(entry))}</span>
          <AnimatePresence mode="wait" initial={false}>
            <motion.span
              key={unconfigured ? "unconfigured" : health}
              className="ed-chip"
              data-tone={HEALTH_TONE[health]}
              initial={{ opacity: 0, scale: 0.92 }}
              animate={{ opacity: 1, scale: 1, transition: { duration: 0.2, ease: EASE_OUT } }}
              exit={{ opacity: 0, scale: 0.92, transition: { duration: 0.1, ease: EASE_IN } }}
            >
              <span className="ed-chip__dot" aria-hidden="true" />
              {unconfigured ? t("providers.health.notConfigured") : t(`providers.health.${health}`)}
            </motion.span>
          </AnimatePresence>
        </div>
        {details.length > 0 ? <p className="ed-provider__details">{details.join(" · ")}</p> : null}
        {entry.health === "needsUpdate" && entry.latestVersion && !entry.version ? (
          <p className="ed-provider__details">{t("providers.updateTo", { version: entry.latestVersion })}</p>
        ) : null}
        {entry.message ? <p className="ed-provider__message">{text(entry.message)}</p> : null}
        {manualLogin ? <p className="ed-provider__message">{t("providers.loginManually", { name: providerName(entry, text) })}</p> : null}
        {entry.brand.kind === "harness" && entry.brand.id === "antigravity" && entry.health === "needsLogin" ? (
          <p className="ed-provider__message">{t("providers.separateLogin", { name: entry.name })}</p>
        ) : null}
        {entry.operation && entry.operation !== "detecting" ? (
          <p className="ed-provider__progress" role="status">
            <span className="ed-provider__spinner" aria-hidden="true" />
            {t(`providers.operation.${entry.operation}`)}
          </p>
        ) : null}
        {editingKey && caps.key ? <KeyForm entry={entry} onDone={() => onEditKey(false)} /> : null}
        {editingKey && caps.executable ? <ProgramForm entry={entry} onDone={() => onEditKey(false)} /> : null}
      </div>
      <div className="ed-provider__actions" data-stack={actions.length > 2 || undefined}>
        {actions.map((action) => (
          <Button
            key={action.id}
            size="sm"
            tone={action.tone}
            icon={action.icon}
            disabled={busy}
            aria-expanded={action.id === "key" || action.id === "program" ? editingKey : undefined}
            onClick={action.run}
          >
            {action.label}
          </Button>
        ))}
      </div>
    </li>
  );
}

const ARGUMENT = /^[a-zA-Z0-9._-]+$/;

function ProgramForm({ entry, onDone }: { readonly entry: ProviderEntry; readonly onDone: () => void }) {
  const runtime = useRuntime();
  const { t } = useI18n();
  const [program, setProgram] = useState(entry.executable ?? "");
  const [line, setLine] = useState("");
  const [busy, setBusy] = useState(false);
  const parsed = splitArguments(line);
  const badArgument = parsed.args.find((value) => !ARGUMENT.test(value) || value.length > 80);
  const absolute = program.trim().startsWith("/");
  const valid = absolute && parsed.complete && !badArgument && parsed.args.length <= 16;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!valid) return;
    setBusy(true);
    const ok = await runtime.providers.configureExecutable(entry.id, program.trim(), parsed.args);
    setBusy(false);
    if (ok) onDone();
  };

  return (
    <form className="ed-keyform" onSubmit={submit}>
      <label className="ed-field">
        <span className="ed-field__label">{t("providers.programForm.program")}</span>
        <input
          className="ed-input ed-input--mono"
          value={program}
          placeholder="/usr/local/bin/agent"
          aria-invalid={program.trim().length > 0 && !absolute}
          onChange={(event) => setProgram(event.target.value)}
        />
        {program.trim().length > 0 && !absolute ? <span className="ed-field__error">{t("providers.programForm.absolute")}</span> : null}
      </label>
      <label className="ed-field">
        <span className="ed-field__label">{t("providers.programForm.args")}</span>
        <input className="ed-input ed-input--mono" value={line} placeholder="--acp" aria-invalid={Boolean(badArgument) || !parsed.complete} onChange={(event) => setLine(event.target.value)} />
        {badArgument || !parsed.complete ? <span className="ed-field__error">{t("providers.programForm.argRule")}</span> : null}
      </label>
      <div className="ed-keyform__row">
        <Button type="submit" size="sm" tone="primary" busy={busy} disabled={!valid}>
          {t("providers.programForm.save")}
        </Button>
        <Button size="sm" tone="ghost" onClick={onDone}>
          {t("providers.cancel")}
        </Button>
      </div>
    </form>
  );
}

function KeyForm({ entry, onDone }: { readonly entry: ProviderEntry; readonly onDone: () => void }) {
  const runtime = useRuntime();
  const { t, text } = useI18n();
  const [key, setKey] = useState("");
  const [baseUrl, setBaseUrl] = useState(entry.baseUrl ?? "");
  const [busy, setBusy] = useState(false);
  const keyId = useId();
  const noteId = useId();
  const needsBaseUrl = entry.capabilities.baseUrl;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!key.trim()) return;
    setBusy(true);
    const ok = await runtime.providers.setApiKey(entry.id, key, needsBaseUrl ? baseUrl.trim() : undefined);
    setBusy(false);
    if (ok) onDone();
  };

  return (
    <form className="ed-keyform" onSubmit={submit}>
      {needsBaseUrl ? (
        <label className="ed-field">
          <span className="ed-field__label">{t("providers.keyForm.baseUrl")}</span>
          <input
            className="ed-input ed-input--mono"
            type="url"
            value={baseUrl}
            placeholder="https://"
            onChange={(event) => setBaseUrl(event.target.value)}
            spellCheck={false}
          />
        </label>
      ) : null}
      <label className="ed-field" htmlFor={keyId}>
        <span className="ed-field__label">{t("providers.keyForm.label", { name: providerName(entry, text) })}</span>
      </label>
      <div className="ed-keyform__row">
        <input
          id={keyId}
          className="ed-input ed-input--mono"
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={key}
          placeholder={t("providers.keyForm.placeholder")}
          aria-describedby={noteId}
          onChange={(event) => setKey(event.target.value)}
          autoFocus
        />
        <Button type="submit" tone="primary" size="sm" busy={busy} disabled={!key.trim()}>
          {t("providers.keyForm.save")}
        </Button>
        <Button size="sm" tone="ghost" onClick={onDone}>
          {t("providers.cancel")}
        </Button>
      </div>
      <p id={noteId} className="ed-field__hint">
        {t("providers.keyForm.note")}
      </p>
    </form>
  );
}

function ConfirmOperation({ confirmation, onClose }: { readonly confirmation: Confirmation | null; readonly onClose: () => void }) {
  const runtime = useRuntime();
  const { t } = useI18n();
  const bodyId = useId();
  const entry = confirmation?.entry;
  const name = entry?.name ?? "";
  const version = entry?.latestVersion ?? "";
  const install = confirmation?.kind === "install";
  return (
    <Dialog
      open={Boolean(confirmation)}
      title={install ? t("providers.confirmInstall.title", { name }) : t("providers.confirmUpdate.title", { name, version })}
      onClose={onClose}
      role="alertdialog"
      describedBy={bodyId}
    >
      <p id={bodyId} className="ed-dialog__body">
        {install ? t("providers.confirmInstall.body", { name }) : t("providers.confirmUpdate.body", { name })}
      </p>
      <div className="ed-dialog__actions">
        <Button tone="ghost" onClick={onClose} data-autofocus="">
          {t("providers.cancel")}
        </Button>
        <Button
          tone="primary"
          icon={Download}
          onClick={() => {
            if (entry) void (install ? runtime.providers.install(entry.id) : runtime.providers.update(entry.id));
            onClose();
          }}
        >
          {install ? t("providers.confirmInstall.confirm") : t("providers.confirmUpdate.confirm")}
        </Button>
      </div>
    </Dialog>
  );
}
