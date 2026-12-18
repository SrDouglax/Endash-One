import { Plus, ShieldCheck, Trash } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { PlanLimit, Policy, PolicyAction, PolicyDecision, PolicyRule, PolicyRuleKind, UsageSettings } from "../../../data/ServicesSource";
import { providerName } from "../../../data/ProviderSource";
import { ProviderCompanies } from "../../../data/providerCompanies";
import { planWindowLabel } from "../../../data/planWindows";
import { BrandIcon } from "../../../icons/BrandIcon";
import { markFor } from "../ProvidersSection";
import type { AgentId, BudgetPresetId, BudgetPresets, BudgetUnit, PermissionMode } from "../../../data/types";
import { useI18n, useProviders, useRuntime, useWorkspace } from "../../../runtime/context";
import { Button, IconButton } from "../../common/Button";
import { AgentSelect, Empty, Group, Row, Rows, Section, ServiceStatus, Toggle, useAgentOptions, useServiceData } from "./kit";
import { Select } from "../../common/Select";

const MODES: readonly PermissionMode[] = ["askEverything", "readFreely", "freeInFolder", "fullAccess"];
const KINDS: readonly PolicyRuleKind[] = ["folder", "command", "domain"];
const ACTIONS: Readonly<Record<PolicyRuleKind, readonly PolicyAction[]>> = {
  folder: ["read", "write", "execute"],
  command: ["execute"],
  domain: ["network"],
};

function sameRule(a: PolicyRule, b: PolicyRule): boolean {
  return a.kind === b.kind && a.value === b.value && a.action === b.action && a.decision === b.decision && a.agentId === b.agentId;
}
const DECISIONS: readonly PolicyDecision[] = ["allow", "ask", "deny"];

export function CoreSection() {
  const { t } = useI18n();
  return (
    <Section id="ed-core-title" title={t("services.core.title")} detail={t("services.core.detail")}>
      <ModeGroup />
      <UsageGroup />
      <PolicyGroup />
    </Section>
  );
}

function ModeGroup() {
  const runtime = useRuntime();
  const { t } = useI18n();
  const agents = useAgentOptions();
  const modes = useWorkspace((state) => state.agents);
  const [confirming, setConfirming] = useState<AgentId | null>(null);
  const sandbox = useServiceData(["policy"], (source) => source.sandboxAvailable(), "sandbox");
  const change = (agentId: AgentId, mode: PermissionMode) => {
    if (mode === "fullAccess") {
      setConfirming(agentId);
      return;
    }
    setConfirming(null);
    void runtime.services.attempt((source) => source.setAgentMode(agentId, mode), t("services.core.modeSaved"));
  };
  const grant = (agentId: AgentId) => {
    setConfirming(null);
    void runtime.services.attempt((source) => source.setAgentMode(agentId, "fullAccess"), t("services.core.modeSaved"));
  };
  return (
    <Group title={t("services.core.modes")} detail={t("services.core.modesDetail")}>
      {sandbox.data === false ? (
        <div className="ed-callout ed-callout--danger" role="status">
          <p>{t("services.core.sandboxUnavailable")}</p>
        </div>
      ) : null}
      <Rows>
        {agents.map((agent) => (
          <Row
            key={agent.id}
            title={agent.name}
            body={
              confirming === agent.id ? (
                <div className="ed-callout ed-callout--danger" role="alert">
                  <p>{t("backend.permissions.fullWarning")}</p>
                  <div className="ed-form__actions ed-form__actions--start">
                    <Button size="sm" tone="danger" onClick={() => grant(agent.id)}>
                      {t("services.core.fullConfirm")}
                    </Button>
                    <Button size="sm" tone="secondary" onClick={() => setConfirming(null)}>
                      {t("services.core.fullKeep")}
                    </Button>
                  </div>
                </div>
              ) : null
            }
            actions={
              <Select
                className="ed-select--row"
                label={t("services.core.modeFor", { name: agent.name })}
                value={modes[agent.id]?.permissionMode ?? "readFreely"}
                options={MODES.map((mode) => ({ value: mode, label: t(`permission.mode.${mode}`) }))}
                onChange={(mode) => change(agent.id, mode)}
              />
            }
          />
        ))}
      </Rows>
    </Group>
  );
}

type Draft = {
  readonly usdDay: string;
  readonly usdMonth: string;
  readonly plans: Readonly<Record<string, string>>;
  readonly presets: BudgetPresets;
};

const PRESET_IDS: readonly BudgetPresetId[] = ["small", "medium", "large"];

function planKey(provider: string, window: string): string {
  return `${provider}\u0000${window}`;
}

function amountOf(value: string): number | null {
  const parsed = Number(value.replace(",", "."));
  return value.trim() && Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function draftOf(settings: UsageSettings): Draft {
  return {
    usdDay: settings.usdDay === null ? "" : String(settings.usdDay),
    usdMonth: settings.usdMonth === null ? "" : String(settings.usdMonth),
    plans: Object.fromEntries(settings.plans.map((plan) => [planKey(plan.provider, plan.window), String(plan.percent)])),
    presets: settings.presets,
  };
}

function UsageGroup() {
  const runtime = useRuntime();
  const { t, text, format } = useI18n();
  const entries = useProviders((state) => state.providers);
  const status = useServiceData(["usage"], (source) => source.usageStatus());
  const live = useWorkspace((state) => state.usage);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const settings = status.data?.settings ?? null;
  const settingsKey = settings ? JSON.stringify(settings) : null;
  const latest = useRef(settings);
  latest.current = settings;

  useEffect(() => {
    if (latest.current) setDraft(draftOf(latest.current));
  }, [settingsKey]);

  if (!status.data || !draft) return <ServiceStatus service={status} />;
  const nameOf = (provider: string) => {
    const entry = entries.find((candidate) => candidate.id === provider);
    return entry ? providerName(entry, text) : provider;
  };
  const providers = live.providers.length > 0 ? live.providers : status.data.providers;
  const plans = providers.filter((entry) => entry.kind === "plan");
  const measured = plans.filter((plan) => plan.windows.length > 0);
  const silent = plans.filter((plan) => plan.windows.length === 0);
  const api = providers.filter((entry) => entry.kind === "api");
  const today = api.reduce((sum, entry) => sum + (entry.day ?? 0), 0);
  const month = api.reduce((sum, entry) => sum + (entry.month ?? 0), 0);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    const planLimits: PlanLimit[] = [];
    for (const plan of plans) {
      for (const window of plan.windows) {
        const percent = amountOf(draft.plans[planKey(plan.provider, window.id)] ?? "");
        if (percent !== null) planLimits.push({ provider: plan.provider, window: window.id, percent: Math.min(100, percent) });
      }
    }
    await runtime.services.attempt(
      (source) => source.configureUsage({ usdDay: amountOf(draft.usdDay), usdMonth: amountOf(draft.usdMonth), plans: planLimits, presets: draft.presets }),
      t("services.core.usageSaved"),
    );
    setBusy(false);
  };

  const preset = (unit: BudgetUnit, id: BudgetPresetId, value: string) => {
    const parsed = amountOf(value);
    if (parsed === null) return;
    setDraft({ ...draft, presets: { ...draft.presets, [unit]: { ...draft.presets[unit], [id]: unit === "percent" ? Math.min(100, parsed) : parsed } } });
  };

  return (
    <Group title={t("services.core.usage")} detail={t("services.core.usageDetail")}>
      {status.data.paused ? (
        <div className="ed-callout" role="status">
          <p>{t("services.core.paused")}</p>
          <Button size="sm" tone="primary" onClick={() => void runtime.services.attempt((source) => source.resumeUsage(), t("services.core.resumed"))}>
            {t("services.core.resume")}
          </Button>
        </div>
      ) : null}
      <form className="ed-form ed-usage-form" onSubmit={save}>
        {plans.length > 0 ? (
          <fieldset className="ed-form__set">
            <legend className="ed-form__legend">{t("services.core.plans")}</legend>
            {measured.map((plan) => {
              const entry = entries.find((candidate) => candidate.id === plan.provider);
              const mark = entry ? markFor(entry) : null;
              return (
                <div key={plan.provider} className="ed-usage-plan">
                  <div className="ed-usage-plan__head">
                    <h4 className="ed-usage-plan__name">
                      {mark ? <BrandIcon mark={mark} size={16} /> : null}
                      {entry ? ProviderCompanies.owner(entry, text) : nameOf(plan.provider)}
                      {entry ? <span className="ed-usage-plan__via">{text(ProviderCompanies.connection(entry))}</span> : null}
                    </h4>
                    <span className="ed-field__label ed-usage-plan__column" aria-hidden="true">
                      {t("services.core.planLimit")}
                    </span>
                  </div>
                  {plan.windows.map((window) => {
                    const key = planKey(plan.provider, window.id);
                    const limit = amountOf(draft.plans[key] ?? "");
                    const ratio = Math.min(1, window.percent / (limit ?? 100));
                    const label = text(planWindowLabel(window));
                    return (
                      <div key={key} className="ed-usage-row">
                        <div className="ed-usage-row__main">
                          <p className="ed-usage-row__text">
                            <span>{label}</span>
                            <span className="ed-usage-row__percent">{format.points(window.percent)}</span>
                          </p>
                          <span className="ed-meter" aria-hidden="true">
                            <span className="ed-meter__fill" style={{ transform: `scaleX(${ratio})` }} data-high={ratio >= 0.8 || undefined} />
                          </span>
                          {window.resetAt ? <p className="ed-field__hint">{t("usage.resets", { time: format.relativeTime(window.resetAt) })}</p> : null}
                        </div>
                        <input
                          className="ed-input ed-usage-row__limit"
                          inputMode="decimal"
                          aria-label={t("services.core.planLimitFor", { window: label })}
                          placeholder={t("services.core.noLimit")}
                          value={draft.plans[key] ?? ""}
                          onChange={(event) => setDraft({ ...draft, plans: { ...draft.plans, [key]: event.target.value } })}
                        />
                      </div>
                    );
                  })}
                </div>
              );
            })}
            {silent.length > 0 ? (
              <p className="ed-usage-plan__silent">
                {t("services.core.planSilent", { names: format.list(silent.map((plan) => nameOf(plan.provider))), count: silent.length })}
              </p>
            ) : null}
          </fieldset>
        ) : null}
        <fieldset className="ed-form__set">
          <legend className="ed-form__legend">{t("services.core.money")}</legend>
          <p className="ed-field__hint">{t("services.core.moneySpent", { today: format.money(today), month: format.money(month) })}</p>
          <div className="ed-form__row">
            <label className="ed-field">
              <span className="ed-field__label">{t("services.core.moneyDay")}</span>
              <input className="ed-input" inputMode="decimal" placeholder={t("services.core.noLimit")} value={draft.usdDay} onChange={(event) => setDraft({ ...draft, usdDay: event.target.value })} />
            </label>
            <label className="ed-field">
              <span className="ed-field__label">{t("services.core.moneyMonth")}</span>
              <input className="ed-input" inputMode="decimal" placeholder={t("services.core.noLimit")} value={draft.usdMonth} onChange={(event) => setDraft({ ...draft, usdMonth: event.target.value })} />
            </label>
          </div>
        </fieldset>
        {(["percent", "tokens"] as const).map((unit) => (
          <fieldset key={unit} className="ed-form__set">
            <legend className="ed-form__legend">{unit === "percent" ? t("services.core.presetsPlan") : t("services.core.presetsTokens")}</legend>
            <div className="ed-form__row">
              {PRESET_IDS.map((id) => (
                <label key={id} className="ed-field">
                  <span className="ed-field__label">{t(`budgetPreset.${id}`)}</span>
                  <input
                    key={`${unit}-${id}-${draft.presets[unit][id]}`}
                    className="ed-input"
                    inputMode="decimal"
                    defaultValue={String(draft.presets[unit][id])}
                    onBlur={(event) => preset(unit, id, event.target.value)}
                  />
                </label>
              ))}
            </div>
          </fieldset>
        ))}
        <div className="ed-form__actions">
          <Button type="submit" tone="primary" size="sm" icon={ShieldCheck} busy={busy}>
            {t("services.core.apply")}
          </Button>
        </div>
      </form>
    </Group>
  );
}

function PolicyGroup() {
  const runtime = useRuntime();
  const { t } = useI18n();
  const policy = useServiceData(["policy"], (source) => source.getPolicy());
  const agents = useAgentOptions();
  const [path, setPath] = useState("");
  const [rule, setRule] = useState<PolicyRule>({ agentId: null, kind: "folder", value: "", action: null, decision: "ask" });
  const [shown, setShown] = useState<Policy | null>(null);
  const acknowledged = useRef<Policy | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const inFlight = useRef(0);

  useEffect(() => {
    if (!policy.data || inFlight.current > 0) return;
    acknowledged.current = policy.data;
    setShown(policy.data);
  }, [policy.data]);

  if (!policy.data || !shown) return <ServiceStatus service={policy} />;
  const current = shown;
  const save = (change: (policy: Policy) => Policy, success: string) => {
    inFlight.current += 1;
    setShown((previous) => (previous ? change(previous) : previous));
    queue.current = queue.current.then(async () => {
      const base = acknowledged.current;
      if (base) {
        const next = change(base);
        const ok = await runtime.services.attempt((source) => source.setPolicy(next), success);
        if (ok) acknowledged.current = next;
      }
      inFlight.current -= 1;
      if (inFlight.current === 0) {
        setShown(acknowledged.current);
        policy.reload();
      }
    });
  };
  const agentName = (id: AgentId | null) => (id ? (agents.find((agent) => agent.id === id)?.name ?? id) : t("services.core.allAgents"));

  return (
    <>
      <Group title={t("services.core.sensitive")} detail={t("services.core.sensitiveDetail")}>
        {current.sensitive.length === 0 ? <Empty>{t("services.core.noSensitive")}</Empty> : null}
        <Rows>
          {current.sensitive.map((entry) => (
            <Row
              key={entry}
              title={<code className="ed-code">{entry}</code>}
              actions={
                <IconButton
                  icon={Trash}
                  size="sm"
                  label={t("services.core.remove")}
                  onClick={() => save((policy) => ({ ...policy, sensitive: policy.sensitive.filter((value) => value !== entry) }), t("services.core.policySaved"))}
                />
              }
            />
          ))}
        </Rows>
        <form
          className="ed-form__inline"
          onSubmit={(event) => {
            event.preventDefault();
            const value = path.trim();
            if (!value || current.sensitive.includes(value)) return;
            save(
              (policy) => (policy.sensitive.includes(value) ? policy : { ...policy, sensitive: [...policy.sensitive, value] }),
              t("services.core.policySaved"),
            );
            setPath("");
          }}
        >
          <input
            className="ed-input ed-input--mono"
            value={path}
            placeholder="~/.ssh"
            aria-label={t("services.core.addSensitive")}
            onChange={(event) => setPath(event.target.value)}
          />
          <Button type="submit" size="sm" icon={Plus} disabled={!path.trim()}>
            {t("services.core.add")}
          </Button>
        </form>
      </Group>
      <Group title={t("services.core.rules")} detail={t("services.core.rulesDetail")}>
        {current.rules.length === 0 ? <Empty>{t("services.core.noRules")}</Empty> : null}
        <Rows>
          {current.rules.map((entry, index) => (
            <Row
              key={`${entry.kind}:${entry.value}:${index}`}
              title={<code className="ed-code">{entry.value}</code>}
              meta={[
                t(`services.core.kind.${entry.kind}`),
                entry.action ? t(`services.core.action.${entry.action}`) : t("services.core.anyAction"),
                agentName(entry.agentId),
              ].join(" · ")}
              aside={
                <span className="ed-chip" data-tone={entry.decision === "allow" ? "ok" : entry.decision === "deny" ? "danger" : "warn"}>
                  {t(`services.core.decision.${entry.decision}`)}
                </span>
              }
              actions={
                <IconButton
                  icon={Trash}
                  size="sm"
                  label={t("services.core.remove")}
                  onClick={() => save((policy) => ({ ...policy, rules: policy.rules.filter((candidate) => !sameRule(candidate, entry)) }), t("services.core.policySaved"))}
                />
              }
            />
          ))}
        </Rows>
        <form
          className="ed-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (!rule.value.trim()) return;
            const added = { ...rule, value: rule.value.trim() };
            save(
              (policy) => (policy.rules.some((candidate) => sameRule(candidate, added)) ? policy : { ...policy, rules: [...policy.rules, added] }),
              t("services.core.policySaved"),
            );
            setRule({ ...rule, value: "" });
          }}
        >
          <div className="ed-form__grid">
            <label className="ed-field">
              <span className="ed-field__label">{t("services.core.ruleKind")}</span>
              <Select
                value={rule.kind}
                options={KINDS.map((kind) => ({ value: kind, label: t(`services.core.kind.${kind}`) }))}
                onChange={(kind) => setRule({ ...rule, kind, action: rule.action && ACTIONS[kind].includes(rule.action) ? rule.action : null })}
              />
            </label>
            <label className="ed-field ed-field--wide">
              <span className="ed-field__label">{t("services.core.ruleValue")}</span>
              <input className="ed-input ed-input--mono" value={rule.value} onChange={(event) => setRule({ ...rule, value: event.target.value })} />
            </label>
            <label className="ed-field">
              <span className="ed-field__label">{t("services.core.ruleAction")}</span>
              <Select
                value={rule.action ?? ""}
                options={[
                  { value: "", label: t("services.core.anyAction") },
                  ...ACTIONS[rule.kind].map((action) => ({ value: action, label: t(`services.core.action.${action}`) })),
                ]}
                onChange={(action) => setRule({ ...rule, action: (action || null) as PolicyAction | null })}
              />
            </label>
            <label className="ed-field">
              <span className="ed-field__label">{t("services.core.ruleDecision")}</span>
              <Select
                value={rule.decision}
                options={DECISIONS.map((decision) => ({ value: decision, label: t(`services.core.decision.${decision}`) }))}
                onChange={(decision) => setRule({ ...rule, decision })}
              />
            </label>
            <AgentSelect value={rule.agentId} label={t("services.core.ruleAgent")} allowAll={t("services.core.allAgents")} onChange={(agentId) => setRule({ ...rule, agentId })} />
          </div>
          <div className="ed-form__actions">
            <Button type="submit" size="sm" icon={Plus} disabled={!rule.value.trim()}>
              {t("services.core.addRule")}
            </Button>
          </div>
        </form>
      </Group>
    </>
  );
}
