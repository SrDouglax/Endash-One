import { Download, Eye } from "lucide-react";
import { useState } from "react";
import { importKind } from "../../../data/importKinds";
import type { ImportReport, ImportSource } from "../../../data/ServicesSource";
import type { AgentId } from "../../../data/types";
import { useI18n, useRuntime } from "../../../runtime/context";
import { Button } from "../../common/Button";
import { Segmented } from "../../common/Segmented";
import { AgentSelect, Group, Section } from "./kit";

const SOURCES: readonly ImportSource[] = ["claude", "codex", "t3"];

export function ImportsSection() {
  const runtime = useRuntime();
  const { t } = useI18n();
  const [source, setSource] = useState<ImportSource>("claude");
  const [agentId, setAgentId] = useState<AgentId | null>(null);
  const [preview, setPreview] = useState<ImportReport | null>(null);
  const [result, setResult] = useState<ImportReport | null>(null);
  const [busy, setBusy] = useState<"preview" | "run" | null>(null);

  const reset = () => {
    setPreview(null);
    setResult(null);
  };

  const look = async () => {
    setBusy("preview");
    setResult(null);
    setPreview(await runtime.services.run((services) => services.previewImport(source, agentId)));
    setBusy(null);
  };

  const run = async () => {
    setBusy("run");
    const report = await runtime.services.run((services) => services.runImport(source, agentId));
    setBusy(null);
    if (report) {
      setResult(report);
      runtime.view.toast(t("services.imports.done", { count: report.imported }));
    }
  };

  const counts = Object.entries(preview?.counts ?? {});

  return (
    <Section id="ed-imports-title" title={t("services.imports.title")} detail={t("services.imports.detail")}>
      <div className="ed-form">
        <Segmented
          label={t("services.imports.source")}
          value={source}
          options={SOURCES.map((value) => ({ value, label: t(`services.imports.from.${value}`) }))}
          onChange={(value) => {
            setSource(value);
            reset();
          }}
        />
        <div className="ed-form__row">
          <AgentSelect
            value={agentId}
            label={t("services.imports.agent")}
            allowAll={t("services.imports.everyAgent")}
            onChange={(value) => {
              setAgentId(value);
              reset();
            }}
          />
        </div>
        <div className="ed-form__actions">
          <Button size="sm" icon={Eye} busy={busy === "preview"} onClick={() => void look()}>
            {t("services.imports.preview")}
          </Button>
          <Button size="sm" tone="primary" icon={Download} busy={busy === "run"} disabled={!preview || busy !== null} onClick={() => void run()}>
            {t("services.imports.run")}
          </Button>
        </div>
      </div>
      {preview ? (
        <Group title={t("services.imports.found")}>
          {counts.length === 0 ? (
            <p className="ed-settings__empty">{t("services.imports.nothing")}</p>
          ) : (
            <ul className="ed-facts">
              {counts.map(([kind, count]) => (
                <li key={kind} className="ed-facts__item">
                  {t(`services.imports.kind.${importKind(kind)}`, { count })}
                </li>
              ))}
            </ul>
          )}
        </Group>
      ) : null}
      {result ? (
        <p className="ed-callout" role="status">
          {t("services.imports.summary", { imported: result.imported, skipped: result.skipped })}
        </p>
      ) : null}
    </Section>
  );
}
