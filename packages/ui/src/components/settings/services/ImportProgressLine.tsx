import { X } from "lucide-react";
import { useEffect, useState } from "react";
import type { ImportProgress } from "../../../data/ServicesSource";
import { Collapse } from "../../../motion/Collapse";
import { useI18n, useRuntime } from "../../../runtime/context";

const LIVE: ReadonlySet<ImportProgress["phase"]> = new Set(["started", "running"]);

export function useImportProgress(running: boolean): { readonly progress: ImportProgress | null; readonly finished: number } {
  const runtime = useRuntime();
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [finished, setFinished] = useState(0);
  useEffect(() => {
    if (running) setFinished(0);
  }, [running]);
  useEffect(() => {
    const source = runtime.services.source;
    if (!source) return;
    return source.watchImports((next) => {
      if (next.action !== "run") return;
      if (LIVE.has(next.phase)) setProgress(next);
      else {
        setProgress(null);
        setFinished((count) => count + next.processed);
      }
    });
  }, [runtime]);
  return { progress, finished };
}

export function ImportProgressLine({ total, running }: { readonly total: number; readonly running: boolean }) {
  const runtime = useRuntime();
  const { t, format } = useI18n();
  const { progress, finished } = useImportProgress(running);
  const [stopping, setStopping] = useState(false);
  useEffect(() => {
    if (!running) setStopping(false);
  }, [running]);
  const cancel = () => {
    if (!progress) return;
    setStopping(true);
    void runtime.services.source?.cancelImport(progress.operation).catch(() => setStopping(false));
  };
  const done = finished + (progress?.processed ?? 0);
  const whole = Math.max(total, done);
  const ratio = whole > 0 ? done / whole : 0;
  return (
    <Collapse open={running} gap={12}>
      <div className="ed-import-progress" role="status">
        <div className="ed-import-progress__line">
          <span className="ed-import-progress__label">{t("services.imports.progress", { count: format.number(done), total: format.number(whole) })}</span>
          <button type="button" className="ed-import-group__more ed-import-progress__cancel" disabled={stopping || !progress} onClick={cancel}>
            <X className="ed-import-group__more-icon" aria-hidden="true" />
            {t("services.imports.cancel")}
          </button>
        </div>
        <span className="ed-import-progress__track" aria-hidden="true">
          <span className="ed-import-progress__fill" style={{ transform: `scaleX(${ratio})` }} />
        </span>
      </div>
    </Collapse>
  );
}
