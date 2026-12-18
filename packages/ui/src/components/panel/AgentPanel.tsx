import { File, MessageCircleQuestionMark, MessageSquare, OctagonPause, Reply, ShieldCheck, ShieldX, Square, Trash, X, type LucideIcon } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ACTION_STYLES } from "../../actions/actionCatalog";
import type { Agent, ConversationItem, Party } from "../../data/types";
import { withAgentNames } from "../../support/AgentNames";
import { PanelWidth } from "../../support/PanelWidth";
import { BrandIcon } from "../../icons/BrandIcon";
import { HARNESS_MARKS, PROVIDER_MARKS } from "../../icons/brandMarks";
import { useI18n, useRuntime, useThemeSnapshot, useView, useWorkspace } from "../../runtime/context";
import { AgentGraph } from "../../state/AgentGraph";
import { SpendView } from "../../support/SpendView";
import { describeSpend } from "../common/SpendFigure";
import { APPROVAL_KIND_ICONS } from "../approvals/ApprovalStack";
import { Button, IconButton } from "../common/Button";
import { Segmented } from "../common/Segmented";
import { Markdown } from "../common/Markdown";
import { Composer } from "../composer/Composer";
import { StatusLine } from "../status/StatusLine";
import { ProviderCompanies } from "../../data/providerCompanies";

export function AgentPanel() {
  const selectedId = useView((state) => state.selectedAgentId);
  const agent = useWorkspace((state) => (selectedId ? state.agents[selectedId] : undefined));
  const { tokens } = useThemeSnapshot();
  const [width, setWidth] = useState(() => PanelWidth.clamp(PanelWidth.load(), window.innerWidth));
  useEffect(() => {
    document.documentElement.style.setProperty("--ed-panel-width", `${width}px`);
  }, [width]);
  useEffect(() => {
    const onResize = () => setWidth((current) => PanelWidth.clamp(current, window.innerWidth));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return (
    <AnimatePresence>
      {agent ? (
        <motion.aside
          key="panel"
          className="ed-panel"
          style={{ width }}
          initial={{ opacity: 0, x: 24 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 24, transition: { duration: tokens.motion.durationMicro / 1000, ease: tokens.motion.easeIn } }}
          transition={{ duration: tokens.motion.durationComponent / 1000, ease: tokens.motion.easeOut }}
        >
          <PanelResizer width={width} onChange={setWidth} />
          <PanelContent agent={agent} />
        </motion.aside>
      ) : null}
    </AnimatePresence>
  );
}

function PanelResizer({ width, onChange }: { readonly width: number; readonly onChange: (width: number) => void }) {
  const { t } = useI18n();
  const drag = useRef<{ readonly x: number; readonly width: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const latest = useRef(width);
  latest.current = width;
  const commit = (next: number) => {
    const clamped = PanelWidth.clamp(next, window.innerWidth);
    latest.current = clamped;
    onChange(clamped);
    PanelWidth.save(clamped);
  };
  useEffect(() => {
    if (!dragging) return;
    document.documentElement.dataset.resizing = "panel";
    return () => {
      delete document.documentElement.dataset.resizing;
    };
  }, [dragging]);
  return (
    <div
      className="ed-panel__resize"
      role="separator"
      aria-orientation="vertical"
      aria-label={t("panel.resize")}
      aria-valuemin={PanelWidth.MIN}
      aria-valuemax={PanelWidth.MAX}
      aria-valuenow={width}
      tabIndex={0}
      data-dragging={dragging || undefined}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { x: event.clientX, width };
        setDragging(true);
      }}
      onPointerMove={(event) => {
        if (!drag.current) return;
        onChange(PanelWidth.clamp(drag.current.width + drag.current.x - event.clientX, window.innerWidth));
      }}
      onPointerUp={(event) => {
        if (!drag.current) return;
        commit(drag.current.width + drag.current.x - event.clientX);
        drag.current = null;
        setDragging(false);
      }}
      onPointerCancel={() => {
        if (drag.current) commit(drag.current.width);
        drag.current = null;
        setDragging(false);
      }}
      onDoubleClick={() => commit(PanelWidth.DEFAULT)}
      onKeyDown={(event) => {
        const step = event.shiftKey ? PanelWidth.STEP * 4 : PanelWidth.STEP;
        if (event.key === "ArrowLeft") commit(latest.current + step);
        else if (event.key === "ArrowRight") commit(latest.current - step);
        else if (event.key === "Home") commit(PanelWidth.MAX);
        else if (event.key === "End") commit(PanelWidth.MIN);
        else return;
        event.preventDefault();
      }}
    />
  );
}

type PanelTab = "conversation" | "details" | "requests";

const PANEL_TABS: readonly PanelTab[] = ["conversation", "details", "requests"];

function PanelContent({ agent }: { readonly agent: Agent }) {
  const runtime = useRuntime();
  const { t, text } = useI18n();
  const mainAgentId = useWorkspace((state) => state.mainAgentId);
  const firstPending = useWorkspace((state) => state.approvals.find((approval) => approval.agentId === agent.id)?.id ?? null);
  const pending = useWorkspace((state) => state.approvals.filter((approval) => approval.agentId === agent.id).length);
  const [tab, setTab] = useState<PanelTab>("conversation");
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const harnessMark = agent.harness ? HARNESS_MARKS[agent.harness.id] : null;
  const active = AgentGraph.isBusy(agent);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const view = runtime.view.state;
      if (event.key !== "Escape" || view.menu || view.pendingDelete || view.settings || event.defaultPrevented) return;
      runtime.view.select(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [runtime]);

  return (
    <section className="ed-panel__inner" aria-labelledby={titleId}>
      <header className="ed-panel__header">
        <span className="ed-panel__provider">
          <BrandIcon mark={PROVIDER_MARKS[agent.model.provider]} size={24} decorative={false} />
        </span>
        <div className="ed-panel__titles">
          <h2 id={titleId} className="ed-panel__title">
            {agent.name}
          </h2>
          <p className="ed-panel__model">
            <span>{agent.needsModel ? t("panel.noModel") : agent.model.name}</span>
            {harnessMark && agent.harness ? (
              <span className="ed-badge">
                <BrandIcon mark={harnessMark} size={12} />
                <span>{text(ProviderCompanies.harnessConnection(agent.harness))}</span>
              </span>
            ) : null}
          </p>
        </div>
        <div className="ed-panel__actions">
          {active ? (
            <Button size="sm" icon={Square} onClick={() => void runtime.controller.stopAgent(agent.id)}>
              {t("panel.stop")}
            </Button>
          ) : null}
          {agent.id !== mainAgentId ? (
            <IconButton icon={Trash} label={t("panel.delete")} tone="danger" size="sm" onClick={() => runtime.view.requestDelete(agent.id)} />
          ) : null}
          <IconButton ref={closeRef} icon={X} label={t("panel.close")} size="sm" onClick={() => runtime.view.select(null)} />
        </div>
      </header>
      {agent.needsModel ? (
        <div className="ed-panel__notice">
          <span>{t("panel.needsModel")}</span>
          <Button size="sm" tone="secondary" onClick={() => runtime.view.openModelSwitch(agent.id)}>
            {t("panel.chooseModel")}
          </Button>
        </div>
      ) : null}
      {pending > 0 ? (
        <div className="ed-panel__notice">
          <span>{t("panel.approvalsWaiting", { count: pending })}</span>
          <Button size="sm" tone="secondary" onClick={() => firstPending && runtime.approvals.activate(firstPending)}>
            {t("panel.review")}
          </Button>
        </div>
      ) : null}
      <div className="ed-tabs" role="tablist" aria-label={agent.name}>
        {PANEL_TABS.map((value, index) => (
          <button
            key={value}
            type="button"
            role="tab"
            id={`${titleId}-${value}-tab`}
            aria-controls={`${titleId}-${value}`}
            aria-selected={tab === value}
            tabIndex={tab === value ? 0 : -1}
            className="ed-tabs__tab"
            onClick={() => setTab(value)}
            onKeyDown={(event) => {
              if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
                event.preventDefault();
                const step = event.key === "ArrowRight" ? 1 : PANEL_TABS.length - 1;
                const next = PANEL_TABS[(index + step) % PANEL_TABS.length] ?? "conversation";
                setTab(next);
                document.getElementById(`${titleId}-${next}-tab`)?.focus();
              }
            }}
          >
            {value === "requests" ? t("approvals.history") : t(`panel.${value}`)}
          </button>
        ))}
      </div>
      <div
        className="ed-panel__body"
        role="tabpanel"
        id={`${titleId}-${tab}`}
        aria-labelledby={`${titleId}-${tab}-tab`}
      >
        {tab === "conversation" ? (
          <ConversationView agent={agent} />
        ) : tab === "details" ? (
          <DetailsView agent={agent} />
        ) : (
          <ApprovalHistory agentId={agent.id} />
        )}
      </div>
      <div className="ed-panel__composer">
        <Composer agentId={agent.id} variant="panel" />
      </div>
    </section>
  );
}

function usePartyName() {
  const { t } = useI18n();
  const agents = useWorkspace((state) => state.agents);
  return (party: Party | null) => {
    if (!party) return t("app.you");
    if (party.kind === "user") return t("app.you");
    return agents[party.id]?.name ?? t("app.removedAgent");
  };
}

function itemVisual(item: ConversationItem): { icon: LucideIcon; color: string | null } {
  switch (item.kind) {
    case "message":
      return { icon: MessageSquare, color: null };
    case "stopped":
      return { icon: OctagonPause, color: null };
    case "approved":
      return { icon: ShieldCheck, color: "var(--ed-color-state-done)" };
    case "denied":
      return { icon: ShieldX, color: "var(--ed-color-state-error)" };
    case "consult":
      return { icon: item.answer ? Reply : MessageCircleQuestionMark, color: ACTION_STYLES.consult.color };
    default:
      return { icon: ACTION_STYLES[item.kind].icon, color: ACTION_STYLES[item.kind].color };
  }
}

const PAGE = 200;

function ConversationView({ agent }: { readonly agent: Agent }) {
  const runtime = useRuntime();
  const { t, format, text } = useI18n();
  const items = useWorkspace((state) => state.conversation[agent.id]);
  const streaming = useWorkspace((state) => state.streaming[agent.id]);
  const busy = AgentGraph.isBusy(agent);
  const partyName = usePartyName();
  const agents = useWorkspace((state) => state.agents);
  const named = (text: string) => withAgentNames(text, agents);
  const listRef = useRef<HTMLOListElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const all = items ?? [];
  const [limit, setLimit] = useState(PAGE);
  const visible = all.length > limit ? all.slice(all.length - limit) : all;
  const earlier = all.length - visible.length;
  const [now, setNow] = useState(() => Date.now());
  const pinned = useRef(true);
  const anchor = useRef<number | null>(null);
  const seen = useRef<{ agent: string; last: string | undefined }>({ agent: agent.id, last: undefined });
  const [unread, setUnread] = useState(false);
  const paged = runtime.controller.pagesConversation;
  const [older, setOlder] = useState(paged);
  const fetching = useRef(false);
  const more = earlier > 0 || older;
  useEffect(() => setOlder(paged), [agent.id, paged]);

  const scroller = () => listRef.current?.closest<HTMLElement>(".ed-panel__body") ?? topRef.current?.closest<HTMLElement>(".ed-panel__body") ?? null;

  const showEarlier = async () => {
    if (fetching.current) return;
    const box = scroller();
    if (box) anchor.current = box.scrollHeight - box.scrollTop;
    if (earlier > 0) {
      setLimit((current) => current + PAGE);
      return;
    }
    fetching.current = true;
    const hasMore = await runtime.controller.loadConversationHistory(agent.id);
    fetching.current = false;
    setOlder(hasMore);
    setLimit((current) => current + PAGE);
  };

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const target = topRef.current;
    const root = scroller();
    if (!more || !target || !root) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) void showEarlier();
    }, { root, rootMargin: "240px 0px 0px 0px" });
    observer.observe(target);
    return () => observer.disconnect();
  });

  useEffect(() => {
    const box = scroller();
    if (!box) return;
    const onScroll = () => {
      pinned.current = box.scrollHeight - box.scrollTop - box.clientHeight < 48;
      if (pinned.current) setUnread(false);
    };
    box.addEventListener("scroll", onScroll, { passive: true });
    return () => box.removeEventListener("scroll", onScroll);
  }, [visible.length > 0]);

  const tail = all[all.length - 1];
  const last = tail || streaming ? `${tail?.id ?? ""}:${streaming?.length ?? 0}` : undefined;
  useLayoutEffect(() => {
    const box = scroller();
    const changedAgent = seen.current.agent !== agent.id;
    const grew = last !== seen.current.last;
    seen.current = { agent: agent.id, last };
    if (!box) return;
    if (changedAgent) {
      pinned.current = true;
      anchor.current = null;
      setLimit(PAGE);
    }
    if (!changedAgent && anchor.current !== null && !grew) {
      box.scrollTop = box.scrollHeight - anchor.current;
      anchor.current = null;
      return;
    }
    if (changedAgent || pinned.current) {
      box.scrollTop = box.scrollHeight;
      setUnread(false);
    } else if (grew) {
      setUnread(true);
    }
  }, [last, visible.length, agent.id]);

  const jump = () => {
    const box = scroller();
    if (box) box.scrollTo({ top: box.scrollHeight, behavior: "smooth" });
    pinned.current = true;
    setUnread(false);
  };

  const title = (item: ConversationItem) => {
    const counterpart = partyName(item.counterpart);
    switch (item.kind) {
      case "createAgent":
        return item.direction === "sent"
          ? t("conversation.createdSent", { name: item.text })
          : t("conversation.createdReceived", { name: counterpart });
      case "stopped":
        return item.text === "stoppedByParent"
          ? t("conversation.stoppedByParent")
          : item.text === "stoppedBySystem"
            ? t("conversation.stoppedBySystem")
            : item.text === "stopped"
              ? t("conversation.stoppedNeutral")
              : t("conversation.stopped");
      case "approved":
        return t("conversation.approved", { subject: item.text });
      case "denied":
        return t("conversation.denied", { subject: item.text });
      default: {
        const direction = item.direction === "sent" ? t("conversation.to", { name: counterpart }) : t("conversation.from", { name: counterpart });
        const kind = item.kind === "consult" && item.answer ? t("conversation.kind.consultAnswer") : t(`conversation.kind.${item.kind}`);
        return `${kind} ${direction}`;
      }
    }
  };

  const hasBody = (item: ConversationItem) =>
    item.kind === "sendTask" || item.kind === "returnResult" || item.kind === "askParent" || item.kind === "consult" || item.kind === "message";

  const attachments = (item: ConversationItem) =>
    item.attachments.length > 0 ? (
      <ul className="ed-item__attachments">
        {item.attachments.map((attachment) => (
          <li key={attachment.id} className="ed-attachment ed-attachment--static">
            <File aria-hidden="true" />
            <span className="ed-attachment__name">{attachment.name}</span>
            {attachment.size !== null ? <span className="ed-attachment__size">{format.bytes(attachment.size)}</span> : null}
          </li>
        ))}
      </ul>
    ) : null;

  const labels = visible.map((item) => format.relativeTime(item.at, now));
  const time = (item: ConversationItem, className: string, index: number) =>
    index > 0 && labels[index] === labels[index - 1] ? null : (
      <time className={className} dateTime={new Date(item.at).toISOString()} title={format.absoluteTime(item.at)}>
        {labels[index]}
      </time>
    );

  if (all.length === 0 && !older && !streaming && !busy) {
    return (
      <div className="ed-conversation">
        <p className="ed-empty">{t("panel.empty")}</p>
      </div>
    );
  }

  return (
    <div className="ed-conversation" aria-busy={fetching.current || undefined}>
      {more ? <div ref={topRef} className="ed-conversation__more" aria-hidden="true" /> : null}
      <ol ref={listRef} className="ed-conversation__list">
        {visible.map((item, index) => {
          if (item.kind === "message" && item.counterpart?.kind === "user") {
            const mine = item.direction === "received";
            return (
              <li key={item.id} className="ed-chat" data-from={mine ? "you" : "agent"}>
                <span className="ed-visually-hidden">{mine ? t("app.you") : agent.name}</span>
                {item.text ? mine ? <p className="ed-chat__text">{item.text}</p> : <Markdown text={named(item.text)} className="ed-chat__text" /> : null}
                {attachments(item)}
                {time(item, "ed-chat__time", index)}
              </li>
            );
          }
          const visual = itemVisual(item);
          const Icon = visual.icon;
          return (
            <li key={item.id} className="ed-item" data-direction={item.direction} data-kind={item.kind}>
              <span className="ed-item__icon" style={visual.color ? { color: visual.color } : undefined}>
                <Icon aria-hidden="true" />
              </span>
              <div className="ed-item__content">
                <div className="ed-item__head">
                  <span className="ed-item__title">{title(item)}</span>
                  {time(item, "ed-item__time", index)}
                </div>
                {hasBody(item) && item.text ? <Markdown text={named(item.text)} className="ed-item__text" /> : null}
                {attachments(item)}
              </div>
            </li>
          );
        })}
        {streaming ? (
          <li className="ed-chat" data-from="agent" data-streaming="true" aria-live="off">
            <span className="ed-visually-hidden">{agent.name}</span>
            <Markdown text={named(streaming)} className="ed-chat__text" />
          </li>
        ) : null}
        {busy ? (
          <li className="ed-item ed-item--live" data-state={agent.state} aria-live="polite">
            <span className="ed-item__icon">
              <StatusLine state={agent.state} size="sm" />
            </span>
            <div className="ed-item__content">
              <div className="ed-item__head">
                <span className="ed-item__title ed-panel__state">{t(`state.${agent.state}`)}</span>
                {agent.activity ? <span className="ed-panel__activity">{named(text(agent.activity))}</span> : null}
              </div>
            </div>
          </li>
        ) : null}
      </ol>
      {unread ? (
        <Button size="sm" tone="primary" className="ed-conversation__unread" onClick={jump}>
          {t("panel.newMessages")}
        </Button>
      ) : null}
    </div>
  );
}

function DetailsView({ agent }: { readonly agent: Agent }) {
  const { t, text, format } = useI18n();
  const runtime = useRuntime();
  const presets = useWorkspace((state) => state.usage.presets);
  const isMain = useWorkspace((state) => state.mainAgentId === agent.id);
  const credit = SpendView.of(agent);
  const ratio = credit.ratio;
  const overBudget = credit.overBudget;
  const spend = describeSpend(agent, t, format);
  const topUp = credit.unit ? presets[credit.unit].small : 0;
  return (
    <div className="ed-details">
      <dl className="ed-details__list">
        <div className="ed-details__row">
          <dt>{t("panel.model")}</dt>
          <dd>
            {agent.needsModel ? null : <BrandIcon mark={PROVIDER_MARKS[agent.model.provider]} size={14} />}
            <span>{agent.needsModel ? t("panel.noModel") : agent.model.name}</span>
          </dd>
        </div>
        {agent.needsModel ? null : (
          <div className="ed-details__row">
            <dt>{t("panel.runsThrough")}</dt>
            <dd>{agent.harness ? text(ProviderCompanies.harnessConnection(agent.harness)) : t("panel.apiKey")}</dd>
          </div>
        )}
        {isMain ? null : (
          <div className="ed-details__row">
            <dt>{t("panel.folder")}</dt>
            <dd className="ed-mono">{agent.folder ?? t("node.noFolder")}</dd>
          </div>
        )}
        <div className="ed-details__row">
          <dt>{t("panel.spend")}</dt>
          <dd className="ed-details__meter-cell">
            <span className={overBudget ? "ed-chip ed-chip--danger" : "ed-tabular"}>
              {overBudget ? t("state.overBudget") : (spend.label ?? t("spend.none"))}
            </span>
            {credit.budgeted ? (
              <span className="ed-meter" aria-hidden="true">
                <span className="ed-meter__fill" style={{ transform: `scaleX(${ratio})` }} data-low={ratio < 0.2 || undefined} />
              </span>
            ) : null}
            {credit.budgeted && credit.unit && !credit.closed && AgentGraph.isBusy(agent) && topUp ? (
              <Button
                size="sm"
                tone="ghost"
                className="ed-details__topup"
                onClick={() => credit.unit && void runtime.controller.grantBudget(agent.id, topUp, credit.unit)}
              >
                {t("panel.addBudget", { amount: format.budget(topUp, credit.unit) })}
              </Button>
            ) : null}
          </dd>
        </div>
        <div className="ed-details__row">
          <dt>{t("panel.context")}</dt>
          <dd className="ed-details__meter-cell">
            <span className="ed-tabular">{t("panel.contextUsed", { percent: format.fraction(agent.contextUsage) })}</span>
            <span className="ed-meter" aria-hidden="true">
              <span className="ed-meter__fill ed-meter__fill--neutral" style={{ transform: `scaleX(${agent.contextUsage})` }} />
            </span>
          </dd>
        </div>
        <div className="ed-details__row">
          <dt>{t("panel.permissions")}</dt>
          <dd>{t(`permission.mode.${agent.permissionMode}`)}</dd>
        </div>
        <div className="ed-details__row">
          <dt>{t("panel.delegation")}</dt>
          <dd>{t("panel.delegationDepth", { count: agent.delegationDepth })}</dd>
        </div>
        <div className="ed-details__row">
          <dt>{t("panel.origin")}</dt>
          <dd>{t(`panel.originKind.${agent.origin}`)}</dd>
        </div>
      </dl>
      {agent.harness ? (
        <div className="ed-details__harness">
          <p>{t("harness.note", { name: agent.harness.name })}</p>
          <ul>
            {agent.harness.degraded.map((item) => (
              <li key={item.key}>{text(item)}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

const HISTORY_PAGE = 50;

function ApprovalHistory({ agentId }: { readonly agentId: string }) {
  const runtime = useRuntime();
  const { t, format } = useI18n();
  const history = useWorkspace((state) => state.approvalHistory);
  const entries = useMemo(() => history.filter((entry) => entry.agentId === agentId).reverse(), [history, agentId]);
  const pages = runtime.controller.pagesApprovalHistory;
  const [more, setMore] = useState(pages);
  const [loading, setLoading] = useState(false);
  const oldest = entries.reduce<number | null>(
    (lowest, entry) => (entry.sequence === undefined ? lowest : lowest === null ? entry.sequence : Math.min(lowest, entry.sequence)),
    null,
  );

  const load = async (before: number | null) => {
    setLoading(true);
    const count = await runtime.controller.loadApprovalHistory(agentId, before, HISTORY_PAGE);
    setLoading(false);
    if (count !== null) setMore(count >= HISTORY_PAGE);
  };

  useEffect(() => {
    if (!pages) return;
    setMore(true);
    void load(null);
  }, [agentId, pages]);

  if (entries.length === 0) {
    return (
      <div className="ed-empty">
        <p>{loading ? t("approvals.historyLoading") : t("approvals.historyEmpty")}</p>
        {loading ? null : <p className="ed-empty__detail">{t("approvals.historyDetail")}</p>}
      </div>
    );
  }
  return (
    <>
    <ol className="ed-history">
      {entries.map((entry) => {
        const Icon = entry.kind ? APPROVAL_KIND_ICONS[entry.kind] : null;
        return (
          <li key={entry.id} className="ed-history__item" data-decision={entry.decision}>
            <div className="ed-history__head">
              <span className="ed-history__decision">
                {entry.actor && entry.decision !== "expired"
                  ? t(`approvals.decisionBy.${entry.actor}.${entry.decision}`)
                  : t(`approvals.decision.${entry.decision}`)}
              </span>
              <time className="ed-history__time" dateTime={new Date(entry.resolvedAt).toISOString()} title={format.absoluteTime(entry.resolvedAt)}>
                {format.relativeTime(entry.resolvedAt)}
              </time>
            </div>
            {entry.kind && Icon ? (
              <p className="ed-history__kind">
                <Icon aria-hidden="true" />
                <span>{t(`approvalKind.${entry.kind}`)}</span>
              </p>
            ) : null}
            <code className="ed-history__subject">{entry.subject}</code>
          </li>
        );
      })}
    </ol>
    {pages && more && oldest !== null ? (
      <Button size="sm" tone="ghost" className="ed-history__more" busy={loading} onClick={() => void load(oldest)}>
        {t("approvals.historyEarlier")}
      </Button>
    ) : null}
    </>
  );
}
