import { ArrowUp, File, Image, Paperclip, Square, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import type { AttachmentDraft } from "../../data/AgentWorkspaceSource";
import type { AgentId } from "../../data/types";
import { useI18n, useRuntime, useThemeSnapshot, useView, useWorkspace } from "../../runtime/context";
import { AgentGraph } from "../../state/AgentGraph";
import { IconButton } from "../common/Button";

export interface ComposerProps {
  readonly agentId: AgentId;
  readonly variant: "node" | "panel";
}

interface DraftAttachment extends AttachmentDraft {
  readonly key: string;
}

const MAX_HEIGHT = 168;

export function Composer({ agentId, variant }: ComposerProps) {
  const runtime = useRuntime();
  const { t, format } = useI18n();
  const { tokens } = useThemeSnapshot();
  const agent = useWorkspace((state) => state.agents[agentId]);
  const permissionMode = useWorkspace((state) => state.permissionMode);
  const [text, setText] = useState("");
  const [attachments, setAttachments] = useState<DraftAttachment[]>([]);
  const [sending, setSending] = useState(false);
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
  const active = AgentGraph.isActive(agent.state);
  const canSend = text.trim().length > 0 && !sending;

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!canSend) return;
    setSending(true);
    const ok = await runtime.controller.sendMessage(
      agent.id,
      text.trim(),
      attachments.map(({ key: _key, ...draft }) => draft),
    );
    setSending(false);
    if (ok) {
      setText("");
      setAttachments([]);
      textareaRef.current?.focus();
    }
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
        {variant === "node" ? (
          <span className="ed-composer__meta">
            <span>{agent.model.name}</span>
            <span aria-hidden="true" className="ed-dot" />
            <span>{t(`permission.mode.${permissionMode}`)}</span>
          </span>
        ) : (
          <span className="ed-composer__meta" />
        )}
        {active ? (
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
          aria-busy={sending || undefined}
        />
      </div>
    </form>
  );
}
