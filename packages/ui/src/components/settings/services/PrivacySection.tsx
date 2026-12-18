import { Bug, Send } from "lucide-react";
import { useState, type FormEvent } from "react";
import type { FeedbackBundle } from "../../../data/ServicesSource";
import { useI18n, useRuntime } from "../../../runtime/context";
import { Button } from "../../common/Button";
import { Group, Section, ServiceStatus, Toggle, useServiceData } from "./kit";

const EVENTS: Readonly<Record<string, string>> = {
  "task.started": "taskStarted",
  "task.stopped": "taskStopped",
  "task.completed": "taskCompleted",
  "task.failed": "taskFailed",
  "tool.completed": "toolCompleted",
  "agent.created": "agentCreated",
  "memory.changed": "memoryChanged",
  "context.compacted": "contextCompacted",
  "workspace.changed": "workspaceChanged",
  "mcp.connected": "mcpConnected",
};

export function PrivacySection() {
  const runtime = useRuntime();
  const { t, format } = useI18n();
  const telemetry = useServiceData(["telemetry"], (source) => source.telemetry());
  const [description, setDescription] = useState("");
  const [screenshot, setScreenshot] = useState(false);
  const [busy, setBusy] = useState<"create" | "send" | null>(null);
  const [bundle, setBundle] = useState<FeedbackBundle | null>(null);

  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (!description.trim()) return;
    setBusy("create");
    const image = screenshot ? await runtime.services.capture() : null;
    const created = await runtime.services.run((source) => source.createFeedback(description.trim(), image), t("services.privacy.created"));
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

  const counts = Object.entries(telemetry.data?.counts ?? {});
  const deliverable = Boolean(telemetry.data?.endpoint);

  return (
    <Section id="ed-privacy-title" title={t("services.privacy.title")}>
      <Group title={t("services.privacy.telemetry")} detail={t("services.privacy.telemetryDetail")}>
        {!telemetry.data ? (
          <ServiceStatus service={telemetry} />
        ) : (
          <>
            <Toggle
              checked={telemetry.data.enabled}
              label={t("services.privacy.share")}
              onChange={(enabled) =>
                void runtime.services.attempt((source) => source.setTelemetry(enabled), enabled ? t("services.privacy.on") : t("services.privacy.off"))
              }
            />
            {!deliverable ? <p className="ed-settings__note">{t("services.privacy.localOnly")}</p> : null}
            {counts.length > 0 ? (
              <dl className="ed-facts">
                {counts.map(([name, count]) => (
                  <div key={name} className="ed-facts__item">
                    <dt>{t(`services.privacy.event.${(EVENTS[name] ?? "misc") as "misc"}`)}</dt>
                    <dd>{format.number(count)}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
          </>
        )}
      </Group>
      <Group title={t("services.privacy.report")} detail={t("services.privacy.reportDetail")}>
        <form className="ed-form" onSubmit={create}>
          <label className="ed-field">
            <span className="ed-field__label">{t("services.privacy.what")}</span>
            <textarea
              className="ed-input ed-textarea"
              rows={4}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </label>
          {runtime.services.canCapture ? (
            <Toggle checked={screenshot} label={t("services.privacy.screenshot")} detail={t("services.privacy.screenshotDetail")} onChange={setScreenshot} />
          ) : null}
          <div className="ed-form__actions">
            <Button type="submit" size="sm" icon={Bug} busy={busy === "create"} disabled={!description.trim()}>
              {t("services.privacy.create")}
            </Button>
          </div>
        </form>
        {bundle ? (
          <div className="ed-callout" role="status">
            <p>{t("services.privacy.saved", { folder: bundle.folder })}</p>
            {deliverable ? (
              <Button size="sm" tone="primary" icon={Send} busy={busy === "send"} onClick={() => void send()}>
                {t("services.privacy.send")}
              </Button>
            ) : (
              <p>{t("services.privacy.keptLocal")}</p>
            )}
          </div>
        ) : null}
      </Group>
    </Section>
  );
}
