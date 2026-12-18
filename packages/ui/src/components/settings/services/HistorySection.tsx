import { History } from "lucide-react";
import { useId, useState } from "react";
import type { ChangeItem } from "../../../data/ServicesSource";
import { useI18n, useRuntime } from "../../../runtime/context";
import { Button } from "../../common/Button";
import { Dialog } from "../../common/Dialog";
import { Empty, Row, Rows, Section, ServiceStatus, useServiceData } from "./kit";

export function HistorySection() {
  const runtime = useRuntime();
  const { t, format } = useI18n();
  const changes = useServiceData(["history"], (source) => source.listChanges());
  const [target, setTarget] = useState<ChangeItem | null>(null);
  const bodyId = useId();

  return (
    <Section id="ed-history-title" title={t("services.history.title")} detail={t("services.history.detail")}>
      <ServiceStatus service={changes} />
      {changes.data && changes.data.length === 0 ? <Empty>{t("services.history.none")}</Empty> : null}
      <Rows>
        {(changes.data ?? []).map((change, index) => (
          <Row
            key={change.revision}
            title={change.description}
            meta={[format.relativeTime(change.at), change.revision.slice(0, 8)].join(" · ")}
            aside={index === 0 ? <span className="ed-chip" data-tone="ok">{t("services.history.current")}</span> : null}
            actions={
              index === 0 ? null : (
                <Button size="sm" tone="ghost" icon={History} onClick={() => setTarget(change)}>
                  {t("services.history.rollback")}
                </Button>
              )
            }
          />
        ))}
      </Rows>
      <Dialog open={target !== null} title={t("services.history.confirmTitle")} onClose={() => setTarget(null)} role="alertdialog" describedBy={bodyId}>
        <p id={bodyId} className="ed-dialog__body">
          {t("services.history.confirmBody", { description: target?.description ?? "" })}
        </p>
        <div className="ed-dialog__actions">
          <Button tone="ghost" onClick={() => setTarget(null)} data-autofocus="">
            {t("providers.cancel")}
          </Button>
          <Button
            tone="danger"
            icon={History}
            onClick={() => {
              const revision = target?.revision;
              setTarget(null);
              if (revision) void runtime.services.attempt((source) => source.rollback(revision), t("services.history.rolledBack"));
            }}
          >
            {t("services.history.rollback")}
          </Button>
        </div>
      </Dialog>
    </Section>
  );
}
