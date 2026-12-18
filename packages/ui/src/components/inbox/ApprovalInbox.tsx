import { Check, FileText, Globe, GitMerge, LocateFixed, Lock, SquareTerminal, X, type LucideIcon } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useRef, type RefObject } from "react";
import type { ApprovalKind, ApprovalRequest } from "../../data/types";
import { BrandIcon } from "../../icons/BrandIcon";
import { PROVIDER_MARKS } from "../../icons/brandMarks";
import { useI18n, useMotionSnapshot, useRuntime, useThemeSnapshot, useView, useWorkspace } from "../../runtime/context";
import { AgentGraph } from "../../state/AgentGraph";
import { shortFolder } from "../../support/paths";
import { Button, IconButton } from "../common/Button";
import { useDismiss } from "../common/useDismiss";

const KIND_ICONS: Readonly<Record<ApprovalKind, LucideIcon>> = {
  writeFile: FileText,
  runCommand: SquareTerminal,
  network: Globe,
  readSensitive: Lock,
  mergeWork: GitMerge,
};

export function ApprovalInbox({ anchorRef }: { readonly anchorRef: RefObject<HTMLElement | null> }) {
  const runtime = useRuntime();
  const { t } = useI18n();
  const { tokens } = useThemeSnapshot();
  const { reduced } = useMotionSnapshot();
  const open = useView((state) => state.inboxOpen);
  const approvals = useWorkspace((state) => state.approvals);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => {
    runtime.view.setInboxOpen(false);
    anchorRef.current?.focus();
  }, [runtime, anchorRef]);
  useDismiss(ref, open, close, anchorRef);

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          ref={ref}
          id="ed-inbox"
          className="ed-inbox"
          role="dialog"
          aria-labelledby="ed-inbox-title"
          initial={{ opacity: 0, y: reduced ? 0 : -6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: reduced ? 0 : -4 }}
          transition={{ duration: tokens.motion.durationMicro / 1000, ease: tokens.motion.easeOut }}
          onPointerLeave={() => runtime.view.highlight(null)}
        >
          <h2 id="ed-inbox-title" className="ed-inbox__title">
            {t("inbox.title")}
          </h2>
          {approvals.length === 0 ? (
            <div className="ed-inbox__empty">
              <p className="ed-inbox__empty-title">{t("inbox.empty")}</p>
              <p className="ed-inbox__empty-detail">{t("inbox.emptyDetail")}</p>
            </div>
          ) : (
            <ul className="ed-inbox__list">
              <AnimatePresence initial={false}>
                {approvals.map((approval, index) => (
                  <ApprovalItem key={approval.id} approval={approval} autoFocus={index === 0} />
                ))}
              </AnimatePresence>
            </ul>
          )}
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

function ApprovalItem({ approval, autoFocus }: { readonly approval: ApprovalRequest; readonly autoFocus: boolean }) {
  const runtime = useRuntime();
  const { t, text, format } = useI18n();
  const { tokens } = useThemeSnapshot();
  const agent = useWorkspace((state) => state.agents[approval.agentId]);
  const Icon = KIND_ICONS[approval.kind];
  const name = agent?.name ?? t("app.removedAgent");
  return (
    <motion.li
      layout="position"
      className="ed-approval"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: tokens.motion.durationMicro / 1000 }}
      onPointerEnter={() => runtime.view.highlight(approval.agentId)}
      onFocus={() => runtime.view.highlight(approval.agentId)}
    >
      <div className="ed-approval__agent">
        {agent ? <BrandIcon mark={PROVIDER_MARKS[agent.model.provider]} size={16} /> : null}
        <span className="ed-approval__name">{name}</span>
        <span className="ed-approval__time" title={format.absoluteTime(approval.at)}>
          {format.relativeTime(approval.at)}
        </span>
        {agent ? (
          <IconButton
            size="sm"
            icon={LocateFixed}
            label={t("inbox.showInTree", { name })}
            tooltipSide="left"
            onClick={() => {
              runtime.view.setInboxOpen(false);
              runtime.view.requestReveal(approval.agentId, AgentGraph.of(runtime.workspace.state).ancestors(approval.agentId));
            }}
          />
        ) : null}
      </div>
      <div className="ed-approval__what">
        <Icon className="ed-approval__icon" aria-hidden="true" />
        <span className="ed-approval__kind">{t(`approvalKind.${approval.kind}`)}</span>
      </div>
      <code className="ed-approval__subject">{approval.subject}</code>
      {approval.reason ? <p className="ed-approval__reason">{text(approval.reason)}</p> : null}
      {approval.folder ? <p className="ed-approval__folder">{shortFolder(approval.folder)}</p> : null}
      <div className="ed-approval__actions">
        <Button size="sm" tone="ghost" icon={X} onClick={() => void runtime.controller.deny(approval.id)}>
          {t("inbox.deny")}
        </Button>
        <Button size="sm" tone="primary" icon={Check} autoFocus={autoFocus} onClick={() => void runtime.controller.approve(approval.id)}>
          {t("inbox.approve")}
        </Button>
      </div>
    </motion.li>
  );
}
