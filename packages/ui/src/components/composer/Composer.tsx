import { ArrowUp, File, Image, Paperclip, Square, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useId, useLayoutEffect, useRef, type ClipboardEvent, type FormEvent, type KeyboardEvent } from "react";
import type { AgentId } from "../../data/types";
import { useI18n, useRuntime, useThemeSnapshot, useView, useWorkspace } from "../../runtime/context";
import { AgentGraph } from "../../state/AgentGraph";
import { EMPTY_DRAFT, type ComposerDraft } from "../../state/ViewStore";
import { IconButton } from "../common/Button";

export interface ComposerProps {
  readonly agentId: AgentId;
  readonly variant: "node" | "panel";
}

const MAX_HEIGHT = 168;

export function Composer({ agentId, variant }: ComposerProps) {
  const runtime = useRuntime();
  const { t, format } = useI18n();
  const { tokens } = useThemeSnapshot();
  const agent = useWorkspace((state) => state.agents[agentId]);
  const permissionMode = useWorkspace((state) => state.permissionMode);
  const draft = useView((state) => state.drafts[agentId] ?? EMPTY_DRAFT);
  const sending = useView((state) => state.sending[agentId] === true);
  const { text, attachments } = draft;
  const update = (change: (current: ComposerDraft) => ComposerDraft) => runtime.view.setDraft(agentId, change(runtime.view.draft(agentId)));
  const setText = (value: string) => update((current) => ({ ...current, text: value }));
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const focusRequest = useView((state) => (variant === "node" ? state.composerFocus : 0));

  useEffect(() => {
    if (focusRequest === 0) return;
    let frame = 0;
    let tries = 0;
    const attempt = () => {
      const element = textareaRef.current;
      element?.focus({ preventScroll: true });
      if ((element && document.activeElement === element) || ++tries > 60) return;
      frame = requestAnimationFrame(attempt);
    };
    attempt();
    return () => cancelAnimationFrame(frame);
  }, [focusRequest]);

  useEffect(() => {
    runtime.controller.drafts.ensure(agentId);
  }, [runtime, agentId]);

  useLayoutEffect(() => {
    const element = textareaRef.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, MAX_HEIGHT)}px`;
  }, [text]);

  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    if (!canAttach || event.clipboardData.files.length === 0) return;
    event.preventDefault();
    addFiles(event.clipboardData.files);
  };

  if (!agent) return null;
  const busy = AgentGraph.isBusy(agent);
  const uploading = attachments.some((item) => item.status === "uploading");
  const ready = attachments.filter((item) => item.status !== "failed");
  const canSend = (text.trim().length > 0 || ready.length > 0) && !sending && !busy && !uploading;
  const canAttach = runtime.controller.supportsAttachments;
  const accept = runtime.controller.drafts.accepts(agentId);

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!canSend) return;
    const target = agent.id;
    const submitted = runtime.view.draft(target);
    runtime.view.setDraft(target, EMPTY_DRAFT);
    runtime.view.setSending(target, true);
    const ok = await runtime.controller.sendMessage(
      target,
      submitted.text.trim(),
      submitted.attachments
        .filter((item) => item.status !== "failed")
        .map(({ key: _key, status: _status, preview: _preview, ...rest }) => rest),
    );
    runtime.view.setSending(target, false);
    if (!ok) {
      const current = runtime.view.draft(target);
      runtime.view.setDraft(target, {
        text: current.text ? `${submitted.text}\n${current.text}` : submitted.text,
        attachments: [...submitted.attachments, ...current.attachments],
      });
    }
    if (document.activeElement === document.body) textareaRef.current?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void submit();
    }
  };

  const addFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    void runtime.controller.drafts.attach(agentId, [...files]);
  };

  return (
    <form className={`ed-composer ed-composer--${variant}`} onSubmit={submit}>
      <AnimatePresence initial={false}>
        {attachments.length > 0 ? (
          <motion.ul
            className="ed-composer__attachments"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4 }}
            transition={{ duration: tokens.motion.durationMicro / 1000, ease: tokens.motion.easeOut }}
          >
            {attachments.map((attachment) => {
              const Icon = attachment.kind === "image" ? Image : File;
              return (
                <li key={attachment.key} className="ed-attachment" data-status={attachment.status}>
                  {attachment.preview ? (
                    <img className="ed-attachment__thumb" src={attachment.preview} alt="" />
                  ) : (
                    <Icon aria-hidden="true" />
                  )}
                  <span className="ed-attachment__name" title={attachment.name}>
                    {attachment.name}
                  </span>
                  {attachment.status === "uploading" ? (
                    <span className="ed-attachment__size">{t("composer.uploading")}</span>
                  ) : attachment.status === "failed" ? (
                    <span className="ed-attachment__size ed-attachment__failed">{t("composer.uploadFailed")}</span>
                  ) : attachment.size !== null ? (
                    <span className="ed-attachment__size">{format.bytes(attachment.size)}</span>
                  ) : null}
                  <button
                    type="button"
                    className="ed-attachment__remove"
                    aria-label={t("composer.removeAttachment", { name: attachment.name })}
                    onClick={() => runtime.controller.drafts.remove(agentId, attachment.key)}
                  >
                    <X aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </motion.ul>
        ) : null}
      </AnimatePresence>
      <textarea
        ref={textareaRef}
        className="ed-composer__input"
        rows={1}
        value={text}
        placeholder={t("composer.placeholder", { name: agent.name })}
        aria-label={t("composer.label", { name: agent.name })}
        aria-describedby={hintId}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
      />
      <span id={hintId} className="ed-visually-hidden">
        {t("composer.hint")}
      </span>
      <div className="ed-composer__bar">
        {canAttach ? (
          <>
            <IconButton icon={Paperclip} label={t("composer.attach")} tooltipSide="top" onClick={() => fileRef.current?.click()} />
            <input
              ref={fileRef}
              type="file"
              multiple
              hidden
              accept={accept}
              onChange={(event) => {
                addFiles(event.target.files);
                event.target.value = "";
              }}
            />
          </>
        ) : null}
        {variant === "node" ? (
          <span className="ed-composer__meta">
            <span>{agent.model.name}</span>
            <span aria-hidden="true" className="ed-dot" />
            <span>{t(`permission.mode.${permissionMode}`)}</span>
          </span>
        ) : (
          <span className="ed-composer__meta" />
        )}
        {busy ? (
          <IconButton
            icon={Square}
            label={t("composer.stop")}
            tone="secondary"
            tooltipSide="top"
            onClick={() => void runtime.controller.stopAgent(agent.id)}
          />
        ) : null}
        <IconButton
          icon={ArrowUp}
          label={t("composer.send")}
          tone="primary"
          tooltipSide="top"
          type="submit"
          disabled={!canSend}
          title={busy ? t("composer.busy", { name: agent.name }) : undefined}
          aria-busy={sending || undefined}
        />
      </div>
    </form>
  );
}
