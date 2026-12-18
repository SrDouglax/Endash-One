import { Send } from "lucide-react";
import { useState, type FormEvent, type RefObject } from "react";
import type { FeedbackBundle } from "../../data/ServicesSource";
import { useI18n, useRuntime } from "../../runtime/context";
import { ClientLog } from "../../support/ClientLog";
import { Toggle } from "../settings/services/kit";
import { Button } from "./Button";

interface ReportFormProps {
  readonly deliverable: boolean;
  readonly autoFocus?: boolean;
  readonly conceal?: RefObject<HTMLElement | null>;
  readonly initialDescription?: string;
  readonly size?: "sm" | "md";
  readonly rows?: number;
  readonly onCancel?: () => void;
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}

export function ReportForm({ deliverable, autoFocus, conceal, initialDescription = "", size = "sm", rows = 4, onCancel }: ReportFormProps) {
  const runtime = useRuntime();
  const { t } = useI18n();
  const [description, setDescription] = useState(initialDescription);
  const [screenshot, setScreenshot] = useState(false);
  const [logs, setLogs] = useState(true);
  const [busy, setBusy] = useState<"create" | "send" | null>(null);
  const [bundle, setBundle] = useState<FeedbackBundle | null>(null);

  const capture = async () => {
    const element = conceal?.current;
    if (element) {
      element.style.visibility = "hidden";
      await nextFrame();
    }
    try {
      return await runtime.services.capture();
    } finally {
      if (element) element.style.visibility = "";
    }
  };

  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (!description.trim()) return;
    setBusy("create");
    const image = screenshot ? await capture() : null;
    const created = await runtime.services.run((source) => source.createFeedback(description.trim(), image, logs ? ClientLog.install().text() : null), t("services.privacy.created"));
    setBusy(null);
    if (created) {
      setBundle(created);
      setDescription("");
      setScreenshot(false);
    }
  };

  const send = async () => {
    if (!bundle) return;
    setBusy("send");
    const ok = await runtime.services.attempt((source) => source.sendFeedback(bundle.id), t("services.privacy.sent"));
    setBusy(null);
    if (ok) setBundle(null);
  };

  return (
    <>
      <form className="ed-form" onSubmit={create}>
        <label className="ed-field">
          <span className="ed-field__label">{t("services.privacy.what")}</span>
          <textarea
            className="ed-input ed-textarea"
            rows={rows}
            autoFocus={autoFocus}
            placeholder={t("services.privacy.whatHint")}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </label>
        <Toggle checked={logs} label={t("services.privacy.logs")} detail={t("services.privacy.logsDetail")} onChange={setLogs} />
        {runtime.services.canCapture ? (
          <Toggle checked={screenshot} label={t("services.privacy.screenshot")} detail={t("services.privacy.screenshotDetail")} onChange={setScreenshot} />
        ) : null}
        <div className="ed-form__actions">
          {onCancel ? (
            <Button size={size} tone="ghost" onClick={onCancel}>
              {t("app.crash.cancelReport")}
            </Button>
          ) : null}
          <Button type="submit" size={size} tone={onCancel ? "primary" : "secondary"} busy={busy === "create"} disabled={!description.trim()}>
            {t("services.privacy.create")}
          </Button>
        </div>
      </form>
      {bundle ? (
        <div className="ed-callout" role="status">
          <p className="ed-callout__path">{t("services.privacy.saved", { folder: bundle.folder })}</p>
          {deliverable ? (
            <Button size="sm" tone="primary" icon={Send} busy={busy === "send"} onClick={() => void send()}>
              {t("services.privacy.send")}
            </Button>
          ) : (
            <p>{t("services.privacy.keptLocal")}</p>
          )}
        </div>
      ) : null}
    </>
  );
}
