import { Plus, ShieldCheck, Trash } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import type { CreditSettingsDraft, Policy, PolicyAction, PolicyDecision, PolicyRule, PolicyRuleKind } from "../../../data/ServicesSource";
import type { AgentId, CreditWindow, PermissionMode } from "../../../data/types";
import { useI18n, useRuntime, useWorkspace } from "../../../runtime/context";
import { Button, IconButton } from "../../common/Button";
import { AgentSelect, Empty, Group, Loading, Row, Rows, Section, Toggle, useAgentOptions, useServiceData } from "./kit";

const MODES: readonly PermissionMode[] = ["askEverything", "readFreely", "freeInFolder", "fullAccess"];
const WINDOWS: readonly CreditWindow[] = ["day", "month", "sinceStart"];
const KINDS: readonly PolicyRuleKind[] = ["folder", "command", "domain"];
const ACTIONS: readonly PolicyAction[] = ["read", "write", "execute", "network"];
const DECISIONS: readonly PolicyDecision[] = ["allow", "ask", "deny"];

export function CoreSection() {
  const { t } = useI18n();
  return (
    <Section id="ed-core-title" title={t("services.core.title")} detail={t("services.core.detail")}>
      <ModeGroup />
      <CreditGroup />
      <PolicyGroup />
    </Section>
  );
}

function ModeGroup() {
  const runtime = useRuntime();
  const { t } = useI18n();
  const agents = useAgentOptions();
  const modes = useWorkspace((state) => state.agents);
  const change = (agentId: AgentId, mode: PermissionMode) =>
    void runtime.services.attempt((source) => source.setAgentMode(agentId, mode), t("services.core.modeSaved"));
  return (
    <Group title={t("services.core.modes")} detail={t("services.core.modesDetail")}>
      <Rows>
        {agents.map((agent) => (
          <Row
            key={agent.id}
            title={agent.name}
            actions={
              <select
                className="ed-select"
                aria-label={t("services.core.modeFor", { name: agent.name })}
                value={modes[agent.id]?.permissionMode ?? "readFreely"}
                onChange={(event) => change(agent.id, event.target.value as PermissionMode)}
              >
                {MODES.map((mode) => (
                  <option key={mode} value={mode}>
                    {t(`permission.mode.${mode}`)}
                  </option>
                ))}
              </select>
            }
          />
        ))}
      </Rows>
    </Group>
  );
}

function CreditGroup() {
  const runtime = useRuntime();
  const { t, format } = useI18n();
  const status = useServiceData(["credits"], (source) => source.creditStatus());
  const [draft, setDraft] = useState<CreditSettingsDraft | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (status.data) setDraft(status.data.settings);
  }, [status.data]);

  if (!status.data || !draft) return <Loading />;
  const limit = draft.limit;
  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    await runtime.services.attempt((source) => source.configureCredits(draft), t("services.core.creditsSaved"));
    setBusy(false);
  };

  return (
    <Group title={t("services.core.credits")} detail={t("services.core.spent", { amount: format.credits(status.data.spent) })}>
      {status.data.paused ? (
        <div className="ed-callout" role="status">
          <p>{t("services.core.paused")}</p>
          <Button size="sm" tone="primary" onClick={() => void runtime.services.attempt((source) => source.resumeCredits(), t("services.core.resumed"))}>
            {t("services.core.resume")}
          </Button>
        </div>
      ) : null}
      <form className="ed-form" onSubmit={save}>
        <Toggle
          checked={limit !== null}
          label={t("services.core.limitToggle")}
          detail={t("services.core.limitDetail")}
          onChange={(checked) => setDraft({ ...draft, limit: checked ? { credits: 10_000, window: "day" } : null })}
        />
        {limit ? (
          <div className="ed-form__row">
            <label className="ed-field">
              <span className="ed-field__label">{t("services.core.limitAmount")}</span>
              <input
                className="ed-input"
                type="number"
                min={1}
                step={1}
                value={limit.credits}
                onChange={(event) => setDraft({ ...draft, limit: { ...limit, credits: Math.max(1, Number(event.target.value) || 1) } })}
              />
            </label>
            <label className="ed-field">
              <span className="ed-field__label">{t("services.core.limitWindow")}</span>
              <select
                className="ed-select"
                value={limit.window}
                onChange={(event) => setDraft({ ...draft, limit: { ...limit, window: event.target.value as CreditWindow } })}
              >
                {WINDOWS.map((window) => (
                  <option key={window} value={window}>
                    {t(`services.core.window.${window}`)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        ) : null}
        <div className="ed-form__row">
          {(["small", "medium", "large"] as const).map((preset) => (
            <label key={preset} className="ed-field">
              <span className="ed-field__label">{t("services.core.preset", { name: t(`creditPreset.${preset}`) })}</span>
              <input
                className="ed-input"
                type="number"
                min={1}
                value={draft.presets[preset]}
                onChange={(event) =>
                  setDraft({ ...draft, presets: { ...draft.presets, [preset]: Math.max(1, Number(event.target.value) || 1) } })
                }
              />
            </label>
          ))}
        </div>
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

  if (!policy.data) return <Loading />;
  const current = policy.data;
  const save = (next: Policy, success: string) => {
    void runtime.services.attempt((source) => source.setPolicy(next), success).then((ok) => {
      if (ok) policy.reload();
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
                  onClick={() => save({ ...current, sensitive: current.sensitive.filter((value) => value !== entry) }, t("services.core.policySaved"))}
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
            save({ ...current, sensitive: [...current.sensitive, value] }, t("services.core.policySaved"));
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
                  onClick={() => save({ ...current, rules: current.rules.filter((_, position) => position !== index) }, t("services.core.policySaved"))}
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
            save({ ...current, rules: [...current.rules, { ...rule, value: rule.value.trim() }] }, t("services.core.policySaved"));
            setRule({ ...rule, value: "" });
          }}
        >
          <div className="ed-form__row">
            <label className="ed-field">
              <span className="ed-field__label">{t("services.core.ruleKind")}</span>
              <select className="ed-select" value={rule.kind} onChange={(event) => setRule({ ...rule, kind: event.target.value as PolicyRuleKind })}>
                {KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {t(`services.core.kind.${kind}`)}
                  </option>
                ))}
              </select>
            </label>
            <label className="ed-field ed-field--grow">
              <span className="ed-field__label">{t("services.core.ruleValue")}</span>
              <input className="ed-input ed-input--mono" value={rule.value} onChange={(event) => setRule({ ...rule, value: event.target.value })} />
            </label>
          </div>
          <div className="ed-form__row">
            <label className="ed-field">
              <span className="ed-field__label">{t("services.core.ruleAction")}</span>
              <select
                className="ed-select"
                value={rule.action ?? ""}
                onChange={(event) => setRule({ ...rule, action: (event.target.value || null) as PolicyAction | null })}
              >
                <option value="">{t("services.core.anyAction")}</option>
                {ACTIONS.map((action) => (
                  <option key={action} value={action}>
                    {t(`services.core.action.${action}`)}
                  </option>
                ))}
              </select>
            </label>
            <label className="ed-field">
              <span className="ed-field__label">{t("services.core.ruleDecision")}</span>
              <select className="ed-select" value={rule.decision} onChange={(event) => setRule({ ...rule, decision: event.target.value as PolicyDecision })}>
                {DECISIONS.map((decision) => (
                  <option key={decision} value={decision}>
                    {t(`services.core.decision.${decision}`)}
                  </option>
                ))}
              </select>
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
