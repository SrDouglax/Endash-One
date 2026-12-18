import { AnimatePresence, motion } from "motion/react";
import { EASE_IN, EASE_OUT } from "../../../motion/presets";
import { RotateCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ServicesSource, ServicesTopic } from "../../../data/ServicesSource";
import type { AgentId } from "../../../data/types";
import { useI18n, useRuntime, useWorkspace } from "../../../runtime/context";
import { Button } from "../../common/Button";
import { Select } from "../../common/Select";

export interface ServiceData<T> {
  readonly data: T | null;
  readonly loading: boolean;
  readonly error: string | null;
  readonly reload: () => void;
}

interface Loaded<T> {
  readonly key: string;
  readonly data: T | null;
  readonly error: string | null;
}

export function useServiceData<T>(
  topics: readonly ServicesTopic[],
  load: (source: ServicesSource) => Promise<T>,
  key = "",
): ServiceData<T> {
  const runtime = useRuntime();
  const [loaded, setLoaded] = useState<Loaded<T>>({ key: "", data: null, error: null });
  const [loading, setLoading] = useState(true);
  const loader = useRef(load);
  loader.current = load;
  const generation = useRef(0);
  const current = useRef(key);
  current.current = key;
  const topicKey = topics.join(",");

  const reload = useCallback(() => {
    const ticket = ++generation.current;
    const requested = current.current;
    setLoading(true);
    void runtime.services.load((source) => loader.current(source)).then((result) => {
      if (ticket !== generation.current) return;
      setLoading(false);
      if (!result) return;
      setLoaded(
        result.ok
          ? { key: requested, data: result.value, error: null }
          : (previous) => ({ key: requested, data: previous.key === requested ? previous.data : null, error: result.error }),
      );
    });
  }, [runtime]);

  useEffect(() => {
    reload();
    return runtime.services.watch(topicKey.split(",") as ServicesTopic[], reload);
  }, [runtime, reload, topicKey, key]);

  const fresh = loaded.key === key;
  return { data: fresh ? loaded.data : null, loading, error: fresh ? loaded.error : null, reload };
}

export function ServiceStatus({ service }: { readonly service: ServiceData<unknown> }) {
  const { t } = useI18n();
  if (service.error && !service.data) {
    return (
      <div className="ed-callout ed-callout--danger" role="alert">
        <p>{t("services.loadFailed", { reason: service.error })}</p>
        <Button size="sm" tone="secondary" icon={RotateCw} busy={service.loading} onClick={service.reload}>
          {t("services.retry")}
        </Button>
      </div>
    );
  }
  if (!service.data) return <Loading />;
  return null;
}

export interface SectionProps {
  readonly id: string;
  readonly title: string;
  readonly detail?: string;
  readonly actions?: ReactNode;
  readonly children: ReactNode;
}

export function Section({ id, title, detail, actions, children }: SectionProps) {
  return (
    <section className="ed-settings__section" aria-labelledby={id}>
      <header className="ed-settings__head">
        <h3 id={id} className="ed-settings__title">
          {title}
        </h3>
        {actions ? <div className="ed-settings__head-side">{actions}</div> : null}
      </header>
      {detail ? <p className="ed-settings__note">{detail}</p> : null}
      {children}
    </section>
  );
}

export function Group({ title, detail, children }: { readonly title: string; readonly detail?: string; readonly children: ReactNode }) {
  return (
    <div className="ed-group">
      <div className="ed-group__head">
        <h4 className="ed-group__title">{title}</h4>
        {detail ? <p className="ed-group__detail">{detail}</p> : null}
      </div>
      {children}
    </div>
  );
}

export interface RowProps {
  readonly title: ReactNode;
  readonly meta?: ReactNode;
  readonly body?: ReactNode;
  readonly aside?: ReactNode;
  readonly actions?: ReactNode;
  readonly muted?: boolean;
}

export function Row({ title, meta, body, aside, actions, muted }: RowProps) {
  return (
    <li className="ed-row" data-muted={muted || undefined}>
      <div className="ed-row__main">
        <div className="ed-row__line">
          <span className="ed-row__title">{title}</span>
          {aside}
        </div>
        {meta ? <p className="ed-row__meta">{meta}</p> : null}
        {body ? <div className="ed-row__body">{body}</div> : null}
      </div>
      {actions ? <div className="ed-row__actions">{actions}</div> : null}
    </li>
  );
}

export function Rows({ children, label }: { readonly children: ReactNode; readonly label?: string }) {
  return (
    <ul className="ed-rows" aria-label={label}>
      {children}
    </ul>
  );
}

export function Empty({ children }: { readonly children: ReactNode }) {
  return <p className="ed-settings__empty">{children}</p>;
}

export function Loading() {
  const { t } = useI18n();
  return (
    <p className="ed-settings__empty" role="status">
      {t("services.loading")}
    </p>
  );
}

export interface ToggleProps {
  readonly checked: boolean;
  readonly label: string;
  readonly detail?: ReactNode;
  readonly state?: string;
  readonly disabled?: boolean;
  readonly hideLabel?: boolean;
  readonly onChange: (checked: boolean) => void;
}

export function Toggle({ checked, label, detail, state, disabled, hideLabel, onChange }: ToggleProps) {
  return (
    <label className="ed-toggle" data-bare={hideLabel || undefined}>
      <input
        type="checkbox"
        role="switch"
        className="ed-toggle__input"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="ed-toggle__track" aria-hidden="true">
        <span className="ed-toggle__thumb" />
      </span>
      <span className={hideLabel ? "ed-visually-hidden" : "ed-toggle__text"}>
        <span className="ed-toggle__label">
          {label}
          {state ? (
            <span className="ed-toggle__state" aria-hidden="true">
              <AnimatePresence mode="wait" initial={false}>
                <motion.span
                  key={state}
                  className="ed-toggle__word"
                  initial={{ opacity: 0, y: checked ? 6 : -6 }}
                  animate={{ opacity: 1, y: 0, transition: { duration: 0.18, ease: EASE_OUT } }}
                  exit={{ opacity: 0, y: checked ? -6 : 6, transition: { duration: 0.1, ease: EASE_IN } }}
                >
                  {state}
                </motion.span>
              </AnimatePresence>
            </span>
          ) : null}
        </span>
        {detail ? <span className="ed-toggle__detail">{detail}</span> : null}
      </span>
    </label>
  );
}

export function useAgentOptions(): readonly { readonly id: AgentId; readonly name: string }[] {
  const agents = useWorkspace((state) => state.agents);
  const order = useWorkspace((state) => state.agentOrder);
  return useMemo(
    () => order.map((id) => agents[id]).filter((agent) => agent !== undefined).map((agent) => ({ id: agent.id, name: agent.name })),
    [agents, order],
  );
}

export function AgentSelect({
  value,
  onChange,
  label,
  allowAll,
}: {
  readonly value: AgentId | null;
  readonly onChange: (value: AgentId | null) => void;
  readonly label: string;
  readonly allowAll?: string;
}) {
  const agents = useAgentOptions();
  return (
    <label className="ed-field">
      <span className="ed-field__label">{label}</span>
      <Select
        value={value ?? ""}
        options={[...(allowAll ? [{ value: "", label: allowAll }] : []), ...agents.map((agent) => ({ value: agent.id as string, label: agent.name }))]}
        onChange={(next) => onChange(next ? (next as AgentId) : null)}
      />
    </label>
  );
}

export function Unavailable() {
  const { t } = useI18n();
  return <Empty>{t("services.unavailable")}</Empty>;
}
