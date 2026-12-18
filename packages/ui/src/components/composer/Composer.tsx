import { ArrowUp, File, Image, Paperclip, Square, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useId, useLayoutEffect, useRef, type FormEvent, type KeyboardEvent } from "react";
import type { AgentId } from "../../data/types";
import { useI18n, useRuntime, useThemeSnapshot, useView, useWorkspace } from "../../runtime/context";
import { AgentGraph } from "../../state/AgentGraph";
import { EMPTY_DRAFT, type ComposerAttachment, type ComposerDraft } from "../../state/ViewStore";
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
  const setAttachments = (change: (current: readonly ComposerAttachment[]) => readonly ComposerAttachment[]) =>
    update((current) => ({ ...current, attachments: change(current.attachments) }));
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

  useLayoutEffect(() => {
    const element = textareaRef.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, MAX_HEIGHT)}px`;
  }, [text]);

  if (!agent) return null;
  const busy = AgentGraph.isBusy(agent);
  const canSend = text.trim().length > 0 && !sending && !busy;
  const canAttach = runtime.controller.supportsAttachments;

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
      submitted.attachments.map(({ key: _key, ...rest }) => rest),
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
    if (!files) return;
    const next = [...files].map((file, index) => ({
      key: `${file.name}-${file.size}-${Date.now()}-${index}`,
      name: file.name,
      kind: file.type.startsWith("image/") ? ("image" as const) : ("file" as const),
      size: file.size,
      path: null,
    }));
    setAttachments((current) => [...current, ...next]);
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
                <li key={attachment.key} className="ed-attachment">
                  <Icon aria-hidden="true" />
                  <span className="ed-attachment__name" title={attachment.name}>
                    {attachment.name}
                  </span>
                  {attachment.size !== null ? <span className="ed-attachment__size">{format.bytes(attachment.size)}</span> : null}
                  <button
                    type="button"
                    className="ed-attachment__remove"
                    aria-label={t("composer.removeAttachment", { name: attachment.name })}
                    onClick={() => setAttachments((current) => current.filter((item) => item.key !== attachment.key))}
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
