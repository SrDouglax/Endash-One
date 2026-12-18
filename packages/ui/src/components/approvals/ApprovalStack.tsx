import { Check, FileText, Globe, GitMerge, Lock, SquareTerminal, X, type LucideIcon } from "lucide-react";
import { AnimatePresence, motion, type Variants } from "motion/react";
import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import type { ApprovalKind, ApprovalRequest } from "../../data/types";
import { BrandIcon } from "../../icons/BrandIcon";
import { PROVIDER_MARKS } from "../../icons/brandMarks";
import { useI18n, useMotionSnapshot, useRuntime, useThemeSnapshot, useView, useWorkspace } from "../../runtime/context";
import { AgentGraph } from "../../state/AgentGraph";
import { SETTLE } from "../../motion/presets";
import { Button } from "../common/Button";

export const APPROVAL_KIND_ICONS: Readonly<Record<ApprovalKind, LucideIcon>> = {
  writeFile: FileText,
  runCommand: SquareTerminal,
  network: Globe,
  readSensitive: Lock,
  mergeWork: GitMerge,
};

const SHEETS = 2;
const SHEET_STEP = 6;

export function ApprovalStack({ placement = "canvas" }: { readonly placement?: "canvas" | "modal" }) {
  const runtime = useRuntime();
  const { t } = useI18n();
  const { tokens } = useThemeSnapshot();
  const { reduced } = useMotionSnapshot();
  const approvals = useWorkspace((state) => state.approvals);
  const expanded = useView((state) => state.approvalsExpanded);
  const focus = useView((state) => state.approvalFocus);
  const regionRef = useRef<HTMLElement>(null);
  const holdsFocus = useRef(false);
  const hintId = useId();
  const paneled = useView((state) => placement === "canvas" && state.selectedAgentId !== null);
  const [summoned, setSummoned] = useState(false);
  const compact = (placement === "modal" || paneled) && !summoned;

  useEffect(() => {
    if (!paneled) setSummoned(false);
  }, [paneled]);
  const open = expanded && approvals.length > 1;
  const visible = open ? approvals : approvals.slice(0, 1);
  const hidden = approvals.length - visible.length;

  useEffect(() => {
    if (approvals.length <= 1) runtime.view.setApprovalsExpanded(false);
  }, [approvals.length, runtime]);

  const handled = useRef(focus?.nonce ?? 0);
  useEffect(() => {
    if (!focus || focus.nonce === handled.current) return;
    handled.current = focus.nonce;
    if (placement === "modal" || paneled) setSummoned(true);
    const index = approvals.findIndex((approval) => approval.id === focus.id);
    if (index < 0) return;
    if (index > 0) runtime.view.setApprovalsExpanded(true);
    let frame = 0;
    let tries = 0;
    const attempt = () => {
      const card = regionRef.current?.querySelector<HTMLElement>(`[data-approval-id="${CSS.escape(focus.id)}"]`);
      if (card) {
        card.focus();
        card.scrollIntoView({ block: "nearest" });
        return;
      }
      tries += 1;
      if (tries < 30) frame = requestAnimationFrame(attempt);
    };
    frame = requestAnimationFrame(attempt);
    return () => cancelAnimationFrame(frame);
  }, [focus, approvals, runtime, placement]);

  useEffect(() => {
    if (!holdsFocus.current) return;
    const active = document.activeElement;
    if (active && active !== document.body && regionRef.current?.contains(active)) return;
    if (active && active !== document.body) {
      holdsFocus.current = false;
      return;
    }
    const next = regionRef.current?.querySelector<HTMLElement>(".ed-approval");
    if (next) next.focus();
    else {
      holdsFocus.current = false;
      runtime.view.focusComposer();
    }
  }, [approvals, runtime]);

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || !event.shiftKey || event.altKey || event.code !== "KeyA") return;
      const first = runtime.workspace.state.approvals[0];
      if (!first) return;
      event.preventDefault();
      runtime.view.focusApproval(first.id);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [runtime]);

  if (approvals.length === 0) return null;

  return (
    <section
      ref={regionRef}
      className={placement === "modal" ? "ed-approvals ed-approvals--modal" : "ed-approvals"}
      data-open={open || undefined}
      aria-label={t("approvals.title")}
      aria-describedby={hintId}
      aria-keyshortcuts="Control+Shift+A"
      onPointerLeave={() => runtime.view.highlight(null)}
      onFocus={() => {
        holdsFocus.current = true;
      }}
      onBlur={(event) => {
        const next = event.relatedTarget as Node | null;
        if (event.currentTarget.contains(next)) return;
        runtime.view.highlight(null);
        if (placement === "modal" && next) setSummoned(false);
        if (next) holdsFocus.current = false;
      }}
    >
      <p id={hintId} className="ed-visually-hidden">
        {t("approvals.shortcuts")}
      </p>
      <AnimatePresence mode="popLayout" initial={false}>
        {compact ? (
          <CompactApprovals key="compact" approvals={approvals} onSummon={() => setSummoned(true)} />
        ) : (
          <motion.div
            key="full"
            className="ed-approvals__full"
            initial={placement === "modal" ? { opacity: 0, y: reduced ? 0 : 12, scale: reduced ? 1 : 0.96 } : false}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: reduced ? 0 : 8, scale: reduced ? 1 : 0.98, transition: { duration: 0.1, ease: tokens.motion.easeIn } }}
            transition={{ opacity: { duration: 0.14, ease: tokens.motion.easeOut, delay: 0.03 }, default: reduced ? { duration: 0 } : { ...SETTLE, delay: 0.03 } }}
          >
            {approvals.length > 1 ? (
              <button
                type="button"
                className="ed-approvals__toggle"
                style={{ "--peek": `${open ? 0 : Math.min(SHEETS, hidden) * SHEET_STEP}px` } as CSSProperties}
                aria-expanded={open}
                onClick={() => runtime.view.setApprovalsExpanded(!open)}
              >
                {open ? t("approvals.showFewer") : t("approvals.more", { count: hidden })}
              </button>
            ) : null}
            <div className="ed-approvals__deck">
              <ol className="ed-approvals__list">
                <AnimatePresence initial={false}>
                  {visible.map((approval) => (
                    <ApprovalCard key={approval.id} approval={approval} />
                  ))}
                </AnimatePresence>
              </ol>
              {!open && hidden > 0
                ? Array.from({ length: Math.min(SHEETS, hidden) }, (_, index) => (
                    <motion.span
                      key={index}
                      className="ed-approvals__sheet"
                      aria-hidden="true"
                      initial={{ opacity: 0, y: 0 }}
                      animate={{ opacity: 1, y: -(index + 1) * SHEET_STEP }}
                      transition={{ duration: reduced ? 0 : tokens.motion.durationMicro / 1000, ease: tokens.motion.easeOut }}
                      style={{ zIndex: -1 - index }}
                    />
                  ))
                : null}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

const COMPACT_TEXT: Variants = { gone: { opacity: 0, transition: { duration: 0.06 } } };

function CompactApprovals({ approvals, onSummon }: { readonly approvals: readonly ApprovalRequest[]; readonly onSummon: () => void }) {
  const runtime = useRuntime();
  const { t } = useI18n();
  const { tokens } = useThemeSnapshot();
  const { reduced } = useMotionSnapshot();
  const top = approvals[0];
  const agent = useWorkspace((state) => (top ? state.agents[top.agentId] : undefined));
  const keyApprove = t("approvals.keyApprove");
  const keyDeny = t("approvals.keyDeny");
  if (!top) return null;
  const name = agent?.name ?? t("app.removedAgent");
  const summon = () => {
    onSummon();
    runtime.view.focusApproval(top.id);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLocaleLowerCase();
    if (key === keyApprove.toLocaleLowerCase()) {
      event.preventDefault();
      void runtime.controller.approve(top.id);
    } else if (key === keyDeny.toLocaleLowerCase()) {
      event.preventDefault();
      void runtime.controller.deny(top.id);
    }
  };
  return (
    <motion.div
      className="ed-approvals__compact"
      onKeyDown={onKeyDown}
      initial="hidden"
      animate="shown"
      exit="gone"
      variants={{
        hidden: { opacity: 0, y: reduced ? 0 : 8 },
        shown: { opacity: 1, y: 0, transition: { opacity: { duration: 0.14, ease: tokens.motion.easeOut, delay: 0.03 }, y: reduced ? { duration: 0 } : { ...SETTLE, delay: 0.03 } } },
        gone: { opacity: 0, transition: { duration: 0.1, ease: tokens.motion.easeIn, delay: 0.03 } },
      }}
    >
      <motion.button
        type="button"
        className="ed-approvals__summon"
        variants={COMPACT_TEXT}
        aria-keyshortcuts="Control+Shift+A"
        aria-label={t("approvals.summon", { name })}
        onClick={summon}
      >
        <span className="ed-approvals__count">{t("approvals.count", { count: approvals.length })}</span>
        <span className="ed-approvals__who">
          {agent ? <BrandIcon mark={PROVIDER_MARKS[agent.model.provider]} size={16} /> : null}
          <span className="ed-approvals__name">{name}</span>
        </span>
      </motion.button>
      <motion.button type="button" className="ed-approvals__quick" variants={COMPACT_TEXT} aria-keyshortcuts={keyApprove} onClick={() => void runtime.controller.approve(top.id)}>
        {t("approvals.approve")}
        <kbd className="ed-kbd" aria-hidden="true">
          {keyApprove}
        </kbd>
      </motion.button>
      <motion.button type="button" className="ed-approvals__quick" variants={COMPACT_TEXT} aria-keyshortcuts={keyDeny} onClick={() => void runtime.controller.deny(top.id)}>
        {t("approvals.deny")}
        <kbd className="ed-kbd" aria-hidden="true">
          {keyDeny}
        </kbd>
      </motion.button>
    </motion.div>
  );
}

function ApprovalCard({ approval }: { readonly approval: ApprovalRequest }) {
  const runtime = useRuntime();
  const { t, text, format } = useI18n();
  const { tokens } = useThemeSnapshot();
  const { reduced } = useMotionSnapshot();
  const agent = useWorkspace((state) => state.agents[approval.agentId]);
  const titleId = useId();
  const Icon = APPROVAL_KIND_ICONS[approval.kind];
  const name = agent?.name ?? t("app.removedAgent");
  const keyApprove = t("approvals.keyApprove");
  const keyDeny = t("approvals.keyDeny");

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target as HTMLElement;
    if (target.closest("input, textarea, [contenteditable='true']")) return;
    const key = event.key.toLocaleLowerCase();
    if (key === keyApprove.toLocaleLowerCase()) {
      event.preventDefault();
      void runtime.controller.approve(approval.id);
    } else if (key === keyDeny.toLocaleLowerCase()) {
      event.preventDefault();
      void runtime.controller.deny(approval.id);
    }
  };

  return (
    <motion.li
      layout={reduced ? false : "position"}
      className="ed-approval"
      data-approval-id={approval.id}
      aria-labelledby={titleId}
      tabIndex={-1}
      initial={{ opacity: 0, x: reduced ? 0 : 16 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: reduced ? 0 : 16 }}
      transition={{ duration: tokens.motion.durationComponent / 1000, ease: tokens.motion.easeOut }}
      onPointerEnter={() => runtime.view.highlight(approval.agentId)}
      onFocus={() => runtime.view.highlight(approval.agentId)}
      onKeyDown={onKeyDown}
    >
      <div className="ed-approval__head">
        {agent ? (
          <button
            type="button"
            id={titleId}
            className="ed-approval__name"
            title={t("approvals.showInTree", { name })}
            onClick={() => runtime.view.requestReveal(approval.agentId, AgentGraph.of(runtime.workspace.state).ancestors(approval.agentId))}
          >
            <BrandIcon mark={PROVIDER_MARKS[agent.model.provider]} size={16} />
            <span>{name}</span>
          </button>
        ) : (
          <span id={titleId} className="ed-approval__name">
            {name}
          </span>
        )}
        <time className="ed-approval__time" dateTime={new Date(approval.at).toISOString()} title={format.absoluteTime(approval.at)}>
          {format.relativeTime(approval.at)}
        </time>
      </div>
      <p className="ed-approval__what">
        <Icon className="ed-approval__icon" aria-hidden="true" />
        <span>{t(`approvalKind.${approval.kind}`)}</span>
      </p>
      <code className="ed-approval__subject">{approval.subject}</code>
      {approval.reason ? <p className="ed-approval__reason">{text(approval.reason)}</p> : null}
      {approval.folder ? (
        <p className="ed-approval__folder">
          <span className="ed-visually-hidden">{t("approvals.folder")}</span>
          {approval.folder}
        </p>
      ) : null}
      {approval.kind === "runCommand" && approval.network !== undefined ? (
        <p className="ed-approval__network" data-network={approval.network || undefined}>
          {approval.network ? t("approvals.withNetwork") : t("approvals.withoutNetwork")}
        </p>
      ) : null}
      <div className="ed-approval__actions">
        <Button
          size="sm"
          tone="primary"
          icon={Check}
          className="ed-approval__approve"
          aria-keyshortcuts={keyApprove}
          onClick={() => void runtime.controller.approve(approval.id)}
        >
          {t("approvals.approve")}
          <kbd className="ed-kbd" aria-hidden="true">
            {keyApprove}
          </kbd>
        </Button>
        <Button size="sm" tone="secondary" icon={X} aria-keyshortcuts={keyDeny} onClick={() => void runtime.controller.deny(approval.id)}>
          {t("approvals.deny")}
          <kbd className="ed-kbd" aria-hidden="true">
            {keyDeny}
          </kbd>
        </Button>
      </div>
    </motion.li>
  );
}
