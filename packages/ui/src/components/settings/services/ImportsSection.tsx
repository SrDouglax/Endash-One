import { Download, Eye } from "lucide-react";
import { useRef, useState } from "react";
import { importKind } from "../../../data/importKinds";
import type { ImportReport, ImportSource } from "../../../data/ServicesSource";
import type { AgentId } from "../../../data/types";
import { useI18n, useRuntime, useWorkspace } from "../../../runtime/context";
import { Button } from "../../common/Button";
import { Segmented } from "../../common/Segmented";
import { ImportItems } from "./ImportItems";
import { AgentSelect, Group, Section } from "./kit";

const SOURCES: readonly ImportSource[] = ["claude", "codex", "t3"];

export function ImportsSection() {
  const runtime = useRuntime();
  const { t } = useI18n();
  const mainAgentId = useWorkspace((state) => state.mainAgentId);
  const [source, setSource] = useState<ImportSource>("claude");
  const [project, setProject] = useState<AgentId | null | undefined>(undefined);
  const agentId = project === undefined ? mainAgentId : project;
  const [preview, setPreview] = useState<{ readonly report: ImportReport; readonly source: ImportSource; readonly agentId: AgentId | null } | null>(null);
  const [result, setResult] = useState<ImportReport | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState<"preview" | "run" | null>(null);
  const generation = useRef(0);

  const reset = () => {
    generation.current += 1;
    setPreview(null);
    setResult(null);
    setBusy(null);
  };

  const look = async () => {
    const ticket = ++generation.current;
    const selection = { source, agentId };
    setBusy("preview");
    setResult(null);
    setPreview(null);
    const report = await runtime.services.run((services) => services.previewImport(selection.source, selection.agentId));
    if (ticket !== generation.current) return;
    setBusy(null);
    setPreview(report ? { report, ...selection } : null);
    setSelected(new Set(report?.items.map((item) => item.id) ?? []));
  };

  const matches = preview !== null && preview.source === source && preview.agentId === agentId;

  const run = async () => {
    if (!preview || !matches) return;
    const ticket = generation.current;
    setBusy("run");
    const itemIds = preview.report.items.length > 0 ? [...selected] : undefined;
    const report = await runtime.services.run((services) => services.runImport(preview.source, preview.agentId, itemIds));
    if (ticket !== generation.current) return;
    setBusy(null);
    if (report) {
      setResult(report);
      runtime.view.toast(t("services.imports.done", { count: report.imported }));
    }
  };

  const counts = Object.entries(preview && matches ? preview.report.counts : {});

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
              setProject(value);
              reset();
            }}
          />
        </div>
        <div className="ed-form__actions">
          <Button size="sm" icon={Eye} busy={busy === "preview"} onClick={() => void look()}>
            {t("services.imports.preview")}
          </Button>
          <Button size="sm" tone="primary" icon={Download} busy={busy === "run"} disabled={!matches || busy !== null || (preview.report.items.length > 0 && selected.size === 0)} onClick={() => void run()}>
            {t("services.imports.run")}
          </Button>
        </div>
      </div>
      {matches ? (
        <Group title={t("services.imports.found")}>
          {counts.length === 0 ? (
            <p className="ed-settings__empty">{t("services.imports.nothing")}</p>
          ) : preview.report.items.length > 0 ? (
            <ImportItems items={preview.report.items} selected={selected} onChange={setSelected} />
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
          {t("services.imports.summary", { imported: result.imported, skipped: result.skipped })} {t("services.imports.destination")}
        </p>
      ) : null}
    </Section>
  );
}
