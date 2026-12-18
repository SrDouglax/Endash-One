import { useI18n, useRuntime } from "../../../runtime/context";
import { ReportForm } from "../../common/ReportForm";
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
        <ReportForm deliverable={deliverable} />
      </Group>
    </Section>
  );
}
